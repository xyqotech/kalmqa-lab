variable "project_id" {
  description = "Identifiant du projet Google Cloud (le même que celui du serveur). À renseigner dans terraform.tfvars, jamais ici."
  type        = string
}

variable "region" {
  description = "Région Google Cloud, la même que le serveur et ses sauvegardes."
  type        = string
  default     = "europe-west1"
}

variable "zone" {
  description = "Zone, dans la région choisie."
  type        = string
  default     = "europe-west1-b"
}

variable "machine_type" {
  description = "La même taille que le serveur : on mesure le temps de remise en service sur la machine qu'on aurait vraiment."
  type        = string
  default     = "e2-small"
}

variable "name_prefix" {
  description = "Préfixe de chaque ressource de l'exercice. Distinct de celui du serveur : rien ici ne peut le toucher."
  type        = string
  default     = "exercice-restauration"

  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{2,30}$", var.name_prefix))
    error_message = "Le préfixe compte 3 à 31 caractères : minuscules, chiffres et tirets, en commençant par une lettre."
  }
}

variable "isoler" {
  description = "true : la machine ne peut plus rien envoyer sur Internet. À passer une fois les images téléchargées, AVANT de restaurer : la copie restaurée ne doit écrire à personne."
  type        = bool
  default     = false
}
