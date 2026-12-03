# Goshuin ⛩

Carnet de goshuins à travers le Japon, à installer sur son téléphone (iPhone ou Android), sans App Store.

- **Carte** de tous les temples (寺) et sanctuaires (⛩) visités, avec un repère doré pour les TOAT
- **Liste** avec recherche, tri (date, note, dépenses, nom, préfecture) et filtres (préfecture, ville, type, achat, année, note, TOAT)
- **Fiche par temple** : nom, nom japonais, préfecture, ville, note de 1 à 4 étoiles, mention *Temple of all time* (5 maximum), commentaire
- **Achats** rangés dans la fiche : goshuin écrit, goshuin imprimé, goshuinchō (carnet) ou autre, avec date, prix et photos
- **Sauvegarde** : export et import d'un fichier (photos comprises)

Les données et les photos restent **uniquement sur le téléphone** de chaque personne. Rien n'est envoyé sur un serveur.

## Installer l'app

1. Ouvrir le lien de l'app (GitHub Pages) sur le téléphone.
2. **iPhone** : dans Safari, bouton Partager → « Sur l'écran d'accueil ».
   **Android** : dans Chrome, menu ⋮ → « Installer l'application ».

Pour la partager, il suffit d'envoyer le lien. Chaque personne a sa propre collection.

## Penser à sauvegarder

Le téléphone peut effacer les données d'une web app (par exemple si l'app n'est pas ouverte pendant longtemps, ou si on vide les données de Safari). Dans l'onglet **Collection**, « Exporter une sauvegarde » crée un fichier à ranger dans iCloud Drive, Google Drive ou les Fichiers. « Importer une sauvegarde » le recharge, par exemple sur un nouveau téléphone.

## Technique

- HTML, CSS et JavaScript sans dépendance à installer ni étape de compilation
- Stockage local : IndexedDB (photos compressées à 1600 px)
- Carte : [Leaflet](https://leafletjs.com) et fonds © [OpenStreetMap](https://www.openstreetmap.org/copyright)
- Recherche de lieux : [Nominatim](https://nominatim.org) (OpenStreetMap)
- Service worker : l'app s'ouvre hors connexion ; les zones de carte déjà vues restent en cache

### Mise en ligne avec GitHub Pages

Settings → Pages → *Build and deployment* : Source « Deploy from a branch », branche `main`, dossier `/ (root)`.
Le site est ensuite disponible sur `https://<pseudo>.github.io/Goshuin-App/`.

### Tester en local

```sh
python3 -m http.server 8000
```
puis ouvrir http://localhost:8000.

Après une modification, augmenter `VERSION` dans `sw.js` pour que les téléphones récupèrent la nouvelle version.
