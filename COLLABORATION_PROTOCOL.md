# BOUTIKA AI — Protocole de collaboration ChatGPT ↔ AI Studio

Ce protocole évite les doublons, les écrasements de fichiers et la suppression accidentelle des changements de l'autre assistant.

## Source de vérité
- Dépôt : `alainkoeta066-lab/BUTIKA-Pro`.
- Branche de travail sécurité : `security/hardening-phase-1`.
- Le contenu GitHub et ses commits font foi, pas une ancienne copie locale, un brouillon d'éditeur ou le texte d'une conversation.
- La synchronisation AI Studio n'est pas automatique : ouvrir/synchroniser le dépôt et récupérer la branche avant de commencer.

## Procédure obligatoire avant de coder
```bash
git remote -v
git status --short --branch
git branch --show-current
git fetch origin
git log -5 --oneline --decorate
git diff
git diff origin/security/hardening-phase-1...HEAD
```
Puis lire :
1. `AI_STUDIO_SECURITY_HANDOFF.md`
2. `SECURITY_AUDIT_AND_PLAN.md`
3. Ce fichier.

Si le répertoire contient des modifications locales non enregistrées, les examiner et les préserver. Ne pas lancer de reset, checkout destructif, clean ou remplacement global pour « synchroniser ».

## Pendant les modifications
- Rester sur `security/hardening-phase-1` ; aucune écriture directe sur `main`.
- Ne pas merger le PR ni déployer sans accord explicite du propriétaire.
- Lire la version courante de chaque fichier immédiatement avant de l'éditer. Si elle a changé depuis la dernière lecture, arrêter et réconcilier.
- Faire des patchs minimaux, jamais un remplacement intégral basé sur une copie périmée.
- Une seule session écrit/pousse à la fois. Après le push de l'autre assistant, refaire fetch et relire les changements.
- Rechercher une fonction/service/règle/test existant avant d'en créer un autre.
- Ne pas supprimer ni affaiblir une protection, un test ou un workflow sans justification, tests de remplacement et documentation.
- Ne pas committer de secrets ni de données réelles.

## Après chaque lot
```bash
git diff --check
git diff
```
Exécuter les tests appropriés, puis commit/push sur la branche sécurité. Documenter dans `AI_STUDIO_SECURITY_HANDOFF.md` : SHA du commit, fichiers modifiés, objectif, tests (réussis/échoués/non exécutés), limites et tâches restantes. Transmettre ces informations à l'autre assistant.

## En cas de conflit
Ne pas écraser, supprimer ou choisir silencieusement une version. Suspendre l'écriture, comparer les diffs et préserver les apports utiles des deux côtés. Demander au propriétaire du projet si l'intention n'est pas certaine.

## Règle de validation
Le PR reste en brouillon jusqu'à la réussite de la CI, des tests Firebase Emulator, des tests de sécurité et d'une revue humaine. Un build réussi n'est pas une preuve suffisante de sécurité.
