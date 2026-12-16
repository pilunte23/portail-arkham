# Draft à Arkham

Application web non officielle de draft pour Horreur à Arkham JCE, réalisée
indépendamment d'ArkhamDraft. Elle propose :

- le choix de l'investigateur, de ses options, de la collection et des Tabous ;
- un draft simple, automatique ou en trois étapes ;
- des améliorations et l'import d'un deck public ou d'une decklist ArkhamDB ;
- les cartes signature, les faiblesses et les exports texte et OCTGN ;
- la validation du deck par le moteur d'[arkham.build](https://arkham.build/),
  ainsi qu'un contrôle des cartes possédées.

## Validation et limites

Le moteur arkham.build valide les cartes choisies et le deck final, y compris
les métadonnées et personnalisations d'un deck importé. Les erreurs sont
affichées pendant le draft ; l'export d'un deck incomplet ou non conforme
demande confirmation. Le tirage des propositions utilise encore le filtre de
la stack : certaines cartes légales, notamment personnalisables, ne sont pas
proposées.

La validation ne reconstitue pas l'historique de campagne. Les points gagnés,
les achats et remises d'expérience, le nombre de joueurs et les choix propres
aux scénarios doivent être vérifiés séparément. Le coût affiché lors des
améliorations ne tient pas compte de tous les effets d'autres cartes. Les
Disciplines de Lily Chen peuvent être choisies, mais leur nombre autorisé
dépend de l'expérience totale de la campagne. Les textes Tabou peuvent rester
en anglais. Une validation réussie ne certifie donc pas ces éléments externes.

Le moteur arkham.build est sous licence AGPL-3.0. Son code source, celui de
l'adaptateur et les fichiers de la stack sont disponibles depuis le lien
« code source » en bas de l'application. La version utilisée est épinglée à
la révision `2d9475dfddf1d6da48695218fe42b2aa54dd651a`.

## Configuration sur le NAS

La stack utilise les données publiques de l'[API ArkhamDB française](https://fr.arkhamdb.com/api/)
et les métadonnées publiques d'arkham.build. La construction de l'image
nécessite l'accès à GitHub et au registre npm ; le NAS doit pouvoir accéder à
`api.arkham.build` et le navigateur à ArkhamDB. Le NAS relaie uniquement les
requêtes de métadonnées : aucun deck n'est envoyé à arkham.build. Les textes et
illustrations des cartes appartiennent à leurs ayants droit.

Dans `.env` ou les variables de la stack Dockhand :

```env
ARKHAM_DRAFT_PORT=3311
ARKHAM_DRAFT_IMAGES_PATH=/volume1/docker/game/arkham-horror/data/img/arkham/fr/cards
```

Dans Dockhand, utiliser ce dépôt, la branche `main` et le fichier
`compose.yaml` à la racine. Renseigner les variables dans Dockhand ou dans
un fichier `.env` local à la stack ; ne pas versionner ce fichier.

Le dossier des images est monté en lecture seule et doit déjà exister. Les
images manquantes ne sont pas téléchargées. Depuis ce dossier de stack sur le
NAS, construire et démarrer :

```sh
docker compose up -d --build
```

Ouvrir `http://IP-DU-NAS:3311`. Le port est publié sur les interfaces du NAS :
limiter l'accès au réseau local. Aucun compte, proxy ou base de données n'est
nécessaire. Le deck est conservé uniquement dans la page ouverte ; l'export
texte permet d'en conserver une copie.

Pour tester le filtre historique depuis un navigateur, servir ce dossier et
ouvrir `tests.html`. Les tests du moteur arkham.build et de son adaptateur sont
exécutés pendant la construction de l'image.
