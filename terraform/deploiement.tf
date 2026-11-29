# Le déploiement déclenché depuis GitHub : qui a le droit d'entrer, et à quelles
# conditions.
#
# Jusqu'ici, seul le compte Google du mainteneur pouvait se connecter au serveur.
# Ce fichier ouvre une seconde porte, pour un seul visiteur : le workflow
# « Déployer » de ce dépôt.
#
# Aucune clé n'est créée ni stockée. GitHub présente à Google un jeton signé qui
# dit de quel dépôt, de quelle branche et de quel environnement vient la demande ;
# Google ne l'échange contre un accès que si les trois correspondent (c'est la
# « fédération d'identité »). L'environnement « production » exige, côté GitHub,
# l'approbation du mainteneur avant chaque passage.
#
# À SAVOIR : ce montage fait du compte GitHub une seconde clé de la production.
# Qui peut pousser sur main et approuver un déploiement peut exécuter des
# commandes en administrateur sur le serveur.
#
# Rien n'est créé tant que `github_repository_id` est vide.

locals {
  deploiement_github = var.github_repository_id != ""
}

resource "google_project_service" "identites" {
  for_each = local.deploiement_github ? toset([
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "sts.googleapis.com",
    "oslogin.googleapis.com",
  ]) : toset([])

  service            = each.value
  disable_on_destroy = false
}

# Le guichet où GitHub présente son jeton.
resource "google_iam_workload_identity_pool" "github" {
  count = local.deploiement_github ? 1 : 0

  workload_identity_pool_id = "${var.name_prefix}-github"
  display_name              = "GitHub Actions"

  depends_on = [google_project_service.identites]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  count = local.deploiement_github ? 1 : 0

  workload_identity_pool_id          = google_iam_workload_identity_pool.github[0].workload_identity_pool_id
  workload_identity_pool_provider_id = "deploiement"
  display_name                       = "Deploiement depuis main"

  # Ce que Google retient du jeton de GitHub.
  attribute_mapping = {
    "google.subject"          = "assertion.sub"
    "attribute.repository_id" = "assertion.repository_id"
    "attribute.environment"   = "assertion.environment"
    "attribute.ref"           = "assertion.ref"
  }

  # Les trois conditions, toutes obligatoires. Le dépôt est désigné par son
  # numéro, pas par son nom : un nom se libère et se reprend, un numéro non.
  attribute_condition = join(" && ", [
    "assertion.repository_id == \"${var.github_repository_id}\"",
    "assertion.environment == \"production\"",
    "assertion.ref == \"refs/heads/main\"",
  ])

  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

# L'identité que prend le workflow une fois admis. Elle ne sert qu'à cela.
resource "google_service_account" "deploiement" {
  count = local.deploiement_github ? 1 : 0

  account_id   = "${var.name_prefix}-deploiement"
  display_name = "Deploiement depuis GitHub"

  depends_on = [google_project_service.identites]
}

resource "google_service_account_iam_member" "github_prend_cette_identite" {
  count = local.deploiement_github ? 1 : 0

  service_account_id = google_service_account.deploiement[0].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github[0].name}/attribute.repository_id/${var.github_repository_id}"
}

# Ce que cette identité peut faire : passer le tunnel, ouvrir une session en
# administrateur (le déploiement a besoin de sudo), et lire la description de la
# machine. Le projet ne contient que ce serveur : ces droits ne visent rien d'autre.
resource "google_project_iam_member" "deploiement" {
  for_each = local.deploiement_github ? toset([
    "roles/iap.tunnelResourceAccessor",
    "roles/compute.osAdminLogin",
    "roles/compute.viewer",
  ]) : toset([])

  project = var.project_id
  role    = each.value
  member  = "serviceAccount:${google_service_account.deploiement[0].email}"
}

# Ouvrir une session sur une machine qui a son propre compte de service demande
# le droit de « se servir » de ce compte. Celui du serveur ne sait que déposer
# des sauvegardes : ce droit n'apporte rien de plus.
resource "google_service_account_iam_member" "deploiement_et_compte_du_serveur" {
  count = local.deploiement_github ? 1 : 0

  service_account_id = google_service_account.vm.name
  role               = "roles/iam.serviceAccountUser"
  member             = "serviceAccount:${google_service_account.deploiement[0].email}"
}
