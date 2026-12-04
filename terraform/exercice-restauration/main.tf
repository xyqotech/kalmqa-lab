# Exercice de restauration : une machine JETABLE, pour prouver qu'on sait remonter
# Ytosign depuis une sauvegarde, sur un serveur vide, et combien de temps cela prend.
#
# Tout est à part du serveur de production : un autre réseau, un autre état
# Terraform (ce dossier), un autre préfixe. Détruite à la fin de l'exercice :
#   terraform destroy
#
# Elle reçoit de vraies données : elle n'ouvre donc aucun port sur Internet, n'a
# aucun droit dans le projet, et peut être coupée de toute sortie (variable isoler).

resource "google_compute_network" "exercice" {
  name                    = var.name_prefix
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "exercice" {
  name          = var.name_prefix
  network       = google_compute_network.exercice.id
  region        = var.region
  ip_cidr_range = "10.20.0.0/24"
}

# La seule entrée : SSH par le tunnel de Google (IAP), qui vérifie l'identité.
# Aucune règle n'ouvre le web : le site restauré ne se voit que par un tunnel.
resource "google_compute_firewall" "ssh_iap" {
  name      = "${var.name_prefix}-ssh-iap"
  network   = google_compute_network.exercice.id
  direction = "INGRESS"

  allow {
    protocol = "tcp"
    ports    = ["22"]
  }

  source_ranges = ["35.235.240.0/20"]
  target_tags   = [var.name_prefix]
}

# Couper toute sortie. Le pare-feu de Google suit les connexions : les réponses
# à une session SSH entrante passent toujours. Seul ce qui part de la machine est
# refusé : un e-mail, une notification à un client de l'API, un téléchargement.
resource "google_compute_firewall" "isolement" {
  count = var.isoler ? 1 : 0

  name      = "${var.name_prefix}-isolement"
  network   = google_compute_network.exercice.id
  direction = "EGRESS"
  priority  = 100

  deny {
    protocol = "all"
  }

  destination_ranges = ["0.0.0.0/0"]
  target_tags        = [var.name_prefix]
}

resource "google_compute_instance" "exercice" {
  name         = var.name_prefix
  machine_type = var.machine_type
  zone         = var.zone
  tags         = [var.name_prefix]

  boot_disk {
    # Même système et même disque que le serveur. Détruit avec la machine.
    initialize_params {
      image = "debian-cloud/debian-12"
      size  = 20
      type  = "pd-balanced"
    }
  }

  network_interface {
    subnetwork = google_compute_subnetwork.exercice.id

    # Une adresse publique passagère, pour sortir (installer Docker, télécharger
    # les images) tant que la machine n'est pas isolée. Aucun port n'y est ouvert.
    access_config {}
  }

  metadata = {
    enable-oslogin = "TRUE"
  }

  # Le même script de préparation que le serveur : Docker, mémoire d'échange,
  # /opt/kalmqa. C'est lui aussi qu'on éprouve.
  metadata_startup_script = file("${path.module}/../startup.sh")

  # Pas de compte de service : la machine n'a aucun droit dans le projet. Elle ne
  # lit pas le bucket ; l'archive lui est apportée depuis le poste.

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }
}
