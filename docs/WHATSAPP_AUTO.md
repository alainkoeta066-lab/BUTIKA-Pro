# Envoi automatique WhatsApp réel (prévu en Porte 3)

> **Statut actuel :** dans cette version **démo (Porte 0)**, aucun message WhatsApp n'est envoyé automatiquement en arrière-plan. L'application prépare le bilan localement puis ouvre un lien manuel `https://wa.me/...` dans WhatsApp (ce lien fonctionne déjà aujourd'hui sans clé ni serveur).

---

## Pourquoi l'envoi automatique à heure fixe nécessite un serveur (Porte 3)

Quand l'application est fermée ou que le téléphone est hors ligne, une application installée sur smartphone ne peut pas envoyer un message WhatsApp toute seule de façon fiable sans l'action du commerçant :

1. **Tâche planifiée côté serveur :** un serveur (par exemple une tâche cron ou un planificateur cloud) doit calculer et déclencher l'envoi à l'heure choisie, même si le téléphone du commerçant est éteint ou sans réseau à cet instant.
2. **API officielle WhatsApp Business (Cloud API de Meta) :** l'envoi automatique sans ouvrir l'application WhatsApp sur le téléphone exige de passer par l'API officielle WhatsApp Business hébergée côté serveur.
3. **Modèles de messages approuvés :** pour envoyer une notification automatique en dehors d'une discussion ouverte par le client, Meta demande des modèles (*templates*) validés à l'avance.
4. **Consentement du destinataire :** le destinataire doit avoir accepté explicitement de recevoir ces bilans automatiques sur son numéro WhatsApp.
5. **Coûts et règles par message :** **NON VÉRIFIÉ : à contrôler dans la documentation officielle de Meta** (grille tarifaire par catégorie de message et par pays, limites d'envoi, conditions d'approbation et exigences de compte vérifié).

---

## Ce qui fonctionne dès maintenant vs ce qui reste en Porte 3

- **Fonctionne dès maintenant (manuel)** : la génération du bilan (`computeBilan`), la mise en forme bornée à 1 500 caractères (`formatBilanMessage`), la validation des numéros burkinabè (`+226` + 8 chiffres) et l'ouverture manuelle via lien `wa.me` (`buildWhatsAppLink`).
- **Reste à faire en Porte 3 (après « GO MVP »)** : backend sécurisé, tâche planifiée serveur, vérification des tarifs et règles exactes dans la documentation officielle de Meta, enregistrement des jetons côté serveur uniquement (jamais dans le code mobile ou web), et gestion du consentement.
