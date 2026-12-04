# Exercice de restauration à blanc

Prouver qu'on sait remonter Ytosign **sur un serveur vide**, à partir d'une sauvegarde du
bucket, et mesurer combien de temps cela prend.

- **RTO** (durée de remise en service) : du serveur créé à Ytosign qui répond, étape par
  étape. Le script `deploy/sauvegarde/restaurer` chronomètre sa part.
- **RPO** (données perdues au plus) : par construction, jusqu'à 24 h, puisqu'une sauvegarde
  part chaque nuit. Le script affiche l'âge réel de la sauvegarde utilisée.

La machine est **jetable** et **à part** : un autre réseau, un autre état Terraform (ce
dossier), un autre préfixe que le serveur. Elle reçoit de vraies données : aucun port n'est
ouvert sur Internet, elle n'a aucun droit dans le projet, et on lui coupe toute sortie avant de
restaurer. La copie restaurée ne peut donc écrire à personne : ni e-mail, ni notification à un
client de l'API.

Coût : une `e2-small` et son disque, quelques centimes pour deux ou trois heures.

## Déroulé

Dans bash, depuis la racine du dépôt, sur le poste. Noter l'heure de départ : c'est le début
du RTO.

1. **Créer la machine.** Renseigner `terraform.tfvars` (voir l'exemple), puis :

   ```bash
   terraform -chdir=terraform/exercice-restauration init
   terraform -chdir=terraform/exercice-restauration apply
   ```

2. **Attendre Docker**, installé par le même `startup.sh` que le serveur :

   ```bash
   SSH=$(terraform -chdir=terraform/exercice-restauration output -raw connexion_ssh)
   $SSH --command 'until command -v docker >/dev/null; do sleep 5; done; docker compose version'
   ```

3. **Déposer le dépôt** (deploy/ et monitoring/, tels que publiés sur `main`) :

   ```bash
   git archive origin/main deploy monitoring | $SSH --command 'sudo tar -x -C /opt/kalmqa'
   ```

4. **Écrire `.env` sur la machine.** De nouveaux mots de passe, tirés sur place ; e-mails
   écrits en fichiers ; aucune alerte envoyée ; le site sur `localhost`, avec un certificat
   interne au proxy.

   ```bash
   $SSH --command 'cd /opt/kalmqa/deploy && sudo sh -c "umask 077; {
     echo COMPOSE_PROJECT_NAME=kalmqa
     echo SITE_ADDRESS=localhost
     echo POSTGRES_PASSWORD=$(openssl rand -hex 24)
     echo POSTGRES_MONITORING_PASSWORD=$(openssl rand -hex 24)
     echo GRAFANA_ADMIN_PASSWORD=$(openssl rand -hex 24)
     echo ALLOW_SIGNUP=false
     echo API_ENABLED=true
     echo MAIL_TRANSPORT=file
     echo MAIL_FROM=exercice@localhost
     echo SMTP_URL=smtp://localhost:25
     echo ALERT_EMAIL_TO=
   } > .env"'
   ```

5. **Accès au registre** de l'image privée. Le mainteneur, dans un vrai terminal, ouvre une
   session sur la machine (`$SSH`) puis tape `sudo docker login ghcr.io -u xyqotech` et colle
   le jeton de lecture. Le jeton disparaît avec la machine.

6. **Apporter la sauvegarde.** La machine ne lit pas le bucket : l'archive passe par le poste.

   ```bash
   BUCKET=$(terraform -chdir=terraform output -raw bucket_sauvegardes)
   ARCHIVE=$(gcloud storage ls "gs://$BUCKET/" | sort | tail -n 1)
   mkdir -p /tmp/exercice && gcloud storage cp "$ARCHIVE" /tmp/exercice/
   COPIE=$(terraform -chdir=terraform/exercice-restauration output -raw copie_vers_la_machine)
   MACHINE=$(terraform -chdir=terraform/exercice-restauration output -raw machine)
   $COPIE /tmp/exercice/ytosign-*.tar "$MACHINE":/tmp/
   ```

7. **Télécharger les images**, tant que la machine peut encore sortir :

   ```bash
   $SSH --command 'cd /opt/kalmqa/deploy && sudo docker compose -f compose.prod.yaml pull -q'
   ```

8. **Couper toute sortie**, puis vérifier qu'elle est coupée :

   ```bash
   terraform -chdir=terraform/exercice-restauration apply -var isoler=true
   $SSH --command 'curl -sS -m 5 https://ghcr.io >/dev/null && echo "SORTIE OUVERTE" || echo "sortie coupée"'
   ```

9. **Restaurer**, chronométré par le script :

   ```bash
   $SSH --command 'sudo /opt/kalmqa/deploy/sauvegarde/restaurer /tmp/ytosign-*.tar'
   ```

10. **Regarder le site restauré**, par un tunnel (le navigateur signale le certificat
    interne) : `$SSH -- -N -L 8443:127.0.0.1:443`, puis `https://localhost:8443`.

11. **Tout détruire**, données comprises :

    ```bash
    terraform -chdir=terraform/exercice-restauration destroy
    rm -rf /tmp/exercice
    ```

Ce que l'exercice ne fait pas : faire pointer le nom de domaine vers la machine. Ce serait
couper la production. Sur un vrai serveur de remplacement, il resterait à changer
l'enregistrement DNS, à attendre le certificat, et à installer la sauvegarde de nuit
(`deploy/sauvegarde/installer`) après avoir donné au serveur son compte de service.
