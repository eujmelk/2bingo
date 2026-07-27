# Bingo de soirée

Un bingo d'événements entre amis. Chaque joueur reçoit une carte privée, la garde
dans son iPhone, et tamponne les cases quand la soirée coopère. Premier à remplir
sa carte, bingo. Les suivants font le podium.

Interface en français par défaut, bascule vers l'anglais en un bouton.

---

## Ce que ça fait

- Une carte par joueur, accessible par un lien personnel impossible à deviner
- Liste défilante groupée par niveau, chaque case affiche le joueur concerné puis l'événement
- Tirage au sort : jamais un événement qui te concerne, même nombre de cases par joueur dans chaque niveau
- Les bonus sont en extra et ne bloquent pas le bingo
- Fil anonyme pendant la partie : « quelqu'un vient de marquer », sans dire qui ni quoi
- Le bingo, lui, est annoncé avec le nom
- Journal complet de qui a coché quoi et quand, exportable en CSV
- Console d'hôte pour les joueurs, l'import, la distribution, les liens et les codes QR

## Déploiement sur Portainer

1. Dans Portainer : Stacks, Add stack, colle le contenu de `docker-compose.yml`
   (ou pointe la stack sur ce dépôt Git).
2. Change `ADMIN_KEY`. C'est la seule chose qui protège la console.
3. Mets `BASE_URL` à l'adresse publique du service, par exemple
   `https://bingo.tondomaine.com`. Les liens, les codes QR, la feuille de style
   et le raccourci d'écran d'accueil sont construits à partir de cette valeur.
4. Déploie. La base SQLite vit dans le volume `bingo-data`, elle survit aux
   redéploiements.

### Servir l'app sous un sous-dossier

Si l'adresse publique contient un chemin, par exemple
`https://go.tondomaine.com/bingo/`, mets-la telle quelle dans `BASE_URL`. Le
préfixe en est déduit tout seul et se retrouve dans chaque adresse produite :
feuille de style, scripts, appels d'API, codes QR, manifeste. L'application
répond à la fois sous le préfixe et à la racine, donc peu importe que ton proxy
retire le `/bingo` avant de transmettre ou qu'il le laisse. Au démarrage, le
journal du conteneur affiche le montage retenu.

Pour forcer un préfixe différent de celui de `BASE_URL`, utilise `BASE_PATH`.

Caddy, en laissant le préfixe passer :

```
go.tondomaine.com {
    handle_path /bingo/* {
        reverse_proxy localhost:8088
    }
}
```

### Un mot sur l'accès depuis l'extérieur

Vos amis seront sur le réseau cellulaire, pas sur ton LAN. Il faut donc que le
port soit joignable de l'internet, idéalement en HTTPS derrière Caddy, Nginx
Proxy Manager ou un tunnel Cloudflare. Le HTTPS sert aussi à ce que « Sur l'écran
d'accueil » se comporte comme une vraie application.

### En local, sans Docker

```bash
npm install
npm run dev        # http://localhost:3000, clé d'admin : dev
```

Node 22.5 ou plus récent est requis : le module SQLite est fourni avec le
runtime, il n'y a donc aucune dépendance native à compiler.

## Déroulement d'une soirée

1. Ouvre `https://.../admin?key=TA_CLE`. La clé se garde ensuite dans un cookie.
2. Crée la partie, puis ajoute les joueurs, un nom par ligne.
3. Colle les événements en CSV. En-tête attendu :

   ```csv
   texte,difficulte,cibles,auteur
   "Jean se met à parler de baleines",probable,Jean,Marie
   "Sophie et Jean parlent de leur voyage",peu-probable,Sophie;Jean,Marie
   "Quelqu'un renverse un verre",bonus,,Marc
   ```

   Les niveaux acceptés sont `probable`, `peu-probable`, `improbable`, `bonus`,
   ainsi que leurs équivalents anglais. Plusieurs cibles se séparent par un
   point-virgule. Un événement sans cible peut tomber sur n'importe quelle carte.
   Voir `events-modele.csv`.
4. Clique Distribuer. La console annonce combien de cases par carte et signale
   les événements impossibles à placer (ceux qui ciblent tout le monde).
5. Envoie à chacun son lien, ou fais scanner son code QR. Sur iPhone : Partager,
   puis Sur l'écran d'accueil.
6. Clique Lancer la partie. Les cases deviennent cochables.
7. À la fin, clique Terminer. Les coches se figent et le classement complet
   apparaît, y compris pour ceux qui n'ont pas fini.

## Détails qui répondent aux questions qu'on se pose vers 23 h

**Personne ne peut voir ma liste ?** Non. Un lien ne donne accès qu'à sa propre
carte, et l'API refuse toute case qui n'appartient pas au porteur du lien.

**J'ai coché par erreur.** Retouche la case, une confirmation apparaît. Le
retrait est enregistré dans le journal au même titre que la coche.

**Quelqu'un a partagé son lien.** Console, Nouveau lien. L'ancien meurt
immédiatement.

**Personne n'a fini.** Termine la partie : le classement se fait alors au nombre
de cases cochées, la coche la plus hâtive tranchant les égalités. Un vrai bingo
passe toujours devant.

**Deux téléphones sur la même carte.** Ça fonctionne, l'état se resynchronise
toutes les douze secondes.

## Structure

```
server.js          routes, distribution, détection du bingo
src/db.js          schéma SQLite et accès aux données
src/deal.js        tirage des cartes
src/csv.js         import tolérant, en-têtes français ou anglais
src/i18n.js        les deux dictionnaires
src/views.js       gabarits HTML
public/            feuille de style, scripts client, icônes
```

## Variables d'environnement

| Variable    | Défaut          | Rôle                                        |
| ----------- | --------------- | ------------------------------------------- |
| `ADMIN_KEY` | aléatoire, log  | Clé de la console d'hôte                    |
| `BASE_URL`  | en-têtes HTTP   | Adresse publique, chemin compris            |
| `BASE_PATH` | chemin de `BASE_URL` | Préfixe de montage, si différent       |
| `PORT`      | `3000`          | Port d'écoute interne                       |
| `DATA_DIR`  | `/data`         | Dossier de la base SQLite                   |
| `TZ`        | UTC             | Fuseau pour les heures affichées à l'hôte   |
