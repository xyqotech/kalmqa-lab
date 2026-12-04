output "connexion_ssh" {
  description = "Ouvre une session sur la machine de l'exercice, par le tunnel IAP."
  value       = "gcloud compute ssh ${google_compute_instance.exercice.name} --project ${var.project_id} --zone ${var.zone} --tunnel-through-iap"
}

output "copie_vers_la_machine" {
  description = "Début de la commande qui copie un fichier du poste vers la machine (ajouter : <fichier> <machine>:<chemin>)."
  value       = "gcloud compute scp --project ${var.project_id} --zone ${var.zone} --tunnel-through-iap"
}

output "machine" {
  description = "Le nom de la machine, pour la commande de copie."
  value       = google_compute_instance.exercice.name
}
