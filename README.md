# Le Portail d'Arkham

Portail communautaire non officiel pour Horreur à Arkham JCE, en français. Il
rassemble des initiatives francophones et propose un atelier de draft de decks,
réalisé indépendamment d'ArkhamDraft. Le portail présente notamment :

- Les Voix d'Arkham, Miskat-Arkiv, Carnets d'Arkham, le Discord francophone
  et les outils de construction de decks, dont CGBuilder ;
- un atelier de draft sur une page dédiée, avec une collection commune classée par
  chapitre et cycle selon Arkham.build et l'option d'isoler la boîte de base
  2026 (`core_2026`) ;
- le choix de l'investigateur, de ses options, de la collection et des Tabous ;
- des améliorations et l'import d'un deck public ou d'une decklist ArkhamDB ;
- les cartes signature, les faiblesses et les exports texte, JSON et OCTGN ;
- la validation du deck par le moteur d'[arkham.build](https://arkham.build/),
  ainsi qu'un contrôle des cartes possédées ;
- un Grimoire illustré et des boosters virtuels par investigateur.
- une présentation du scellé dans l'Armurerie, avec un lien vers ArkhamSealed.

Les cartes en français sont chargées depuis l'[API publique ArkhamDB](https://fr.arkhamdb.com/api/).
Le raccourci « Boîte de base (2026) uniquement » sélectionne le paquet
`core_2026` parmi les cartes disponibles dans cette API : il appartient au
cycle `core_ch2` chez Arkham.build. Les autres paquets du chapitre 2 et les
paquets du chapitre 1 restent sélectionnables séparément.

Le menu donne accès à « Ma collection ». Les choix, le Grimoire et le draft en
cours sont enregistrés dans le navigateur, sur cet appareil et pour cette origine
du site. Effacer les données du navigateur les supprime. La nouvelle collection
locale commence vide et n'importe pas les anciennes données du serveur.
Les decks peuvent toujours être exportés et importés manuellement.
Les cases des
cycles sélectionnent ou désélectionnent tous leurs éléments. Si la collection est
modifiée dans un autre onglet pendant un draft, celui-ci garde sa sélection
initiale jusqu'à la prochaine configuration. Le sélecteur
d'investigateur est limité aux extensions sélectionnées et permet une recherche
par nom, classe ou extension.

Le Grimoire affiche les cartes des extensions sélectionnées, y compris les
scénarios. Les cartes sont regroupées par cycle par défaut, ou par nom, classe,
coût ou XP. Elles peuvent s'afficher en images ou en liste, s'agrandir au clic,
et une case permet de masquer les cartes non débloquées. Leur taille se règle
avec un curseur. Chaque investigateur possède son propre stock :
les cartes des boîtes de base sélectionnées sont disponibles d'emblée selon leur
quantité. Les investigateurs de ces boîtes et ceux ayant déjà reçu des cartes
restent accessibles ; les autres sont verrouillés.
Dans la vue « Toute la collection », les investigateurs apparaissent en premier :
leurs chaînes signalent ceux qui sont verrouillés. Choisissez un investigateur
disponible pour accéder à son booster classique et à l'export de son pool.

Le booster classique coûte un point de victoire et donne jusqu'à huit cartes
éligibles, dont une à trois avec XP. Le super booster nécessite d'avoir terminé
une campagne et choisit un investigateur verrouillé de
la collection et lui donne jusqu'à 30 cartes éligibles de niveau zéro ; son
identité est révélée en dernier. Quand tous les investigateurs sont débloqués, il
rend jusqu'à 15 cartes dorées définitivement pour tous leurs investigateurs
éligibles, y compris ceux ajoutés plus tard à la collection. Si les
cartes sont insuffisantes, le contenu réellement attribué est indiqué ; un
booster classique peut alors ne contenir aucune carte XP. Les doublons sont
possibles dans la limite utilisable par l'investigateur. Ces conditions sont
suivies manuellement ; le site ne décompte pas les points et ne vérifie pas les
campagnes terminées. Le tirage est provisoire.
Pour équilibrer facultativement la progression, augmentez la difficulté de la
campagne d'un cran par palier cumulé de 15 XP investis dans le deck, sans dépasser expert.
Ce réglage est lui aussi suivi manuellement.
Entre les scénarios, vous pouvez modifier librement le deck avec les cartes
débloquées et éligibles de l'investigateur, selon ses règles de construction.
Les récompenses et la révélation en cours sont enregistrées avant l'animation,
qui montre chaque carte pendant trois secondes et reprend après rechargement.
Le bouton « Tout afficher » passe directement au récapitulatif et débloque
également l'éventuel investigateur mystère.
Les cartes avec XP scintillent ; un récapitulatif reste affiché jusqu'à sa
fermeture et reste disponible après rechargement.
Les récompenses dorées obtenues lorsqu'il ne reste plus d'investigateur à
débloquer sont accompagnées d'un halo pendant leur révélation. Le son peut
nécessiter une interaction avec la page selon le navigateur.
Si une illustration locale et celle de sa réimpression équivalente manquent,
le Grimoire tente de la charger auprès d'ArkhamDB par le serveur du portail.
Lorsque le navigateur permet le calcul cryptographique, les calculs
d'éligibilité sont conservés dans le navigateur tant que les données des
cartes, la collection et la version Arkham.build sont inchangées. Le premier
calcul reste nécessaire après un changement de collection ou de données.
Dans la vue liste, les colonnes se trient dans chaque section en cliquant sur
leur en-tête ; cliquez sur une miniature pour déplier la carte, puis sur l'image
pour l'ouvrir en plein écran. L'atelier utilise les mêmes colonnes et miniatures.

Pour construire un deck depuis le Grimoire, choisissez un investigateur puis
téléchargez son pool débloqué au format CSV `code,quantity`. Le fichier contient
les cartes de sa collection autorisées par ses règles de construction et les
quantités disponibles, y compris les cartes débloquées par booster. Importez-le
dans la section « Scellé » des réglages du pool de cartes lors de la création d'un deck sur
[Arkham.build](https://arkham.build/). Le CSV utilise des fins de ligne LF,
requises par l'importeur Arkham.build. Le Grimoire ne construit pas le deck et
ne transmet pas votre collection automatiquement : le CSV reste sur votre
appareil jusqu'à ce que vous choisissiez de l'importer.
Le paramètre de lien `sealed_deck_id` d'Arkham.build ne prend en charge que les
pools hébergés par ArkhamSealed, pas un CSV personnel : le lien ne peut donc pas
transmettre automatiquement les cartes du Grimoire.

Les options de construction possibles sont prises en compte. Le halo argenté signale le maximum
pour l'investigateur choisi, le doré le maximum pour tous les investigateurs
éligibles de la collection. Le filtre de l'atelier exclut actuellement les
signatures, faiblesses et cartes personnalisables des boosters ; certaines
règles d'investigateur ne sont pas prises en charge. Le halo doré est désactivé
si l'éligibilité d'un investigateur ne peut être calculée.
Les choix de classe affichés correspondent aux règles propres à l'investigateur ;
leur description résume les limites présentes dans les données ArkhamDB.
Le mode simple propose plusieurs cartes à chaque tour ; le mode chaos tire une
carte automatiquement (ou la propose pour un deck importé). Le mode en trois
étapes permet de régler le nombre de cartes et de propositions pour chaque étape.

Cliquez sur une carte proposée pour la choisir. Le deck, signatures et faiblesses
comprises, peut être trié par nom, type, classe ou coût ; ouvrez une ligne pour
voir la carte ou choisissez l'affichage en images. Les coûts variables ou absents
sont placés après les coûts numériques.

Les identifiants OCTGN sont recherchés par code dans ArkhamDB français puis, si
nécessaire, dans ArkhamDB anglais. Pour une réimpression explicitement reliée à
une carte d'origine par ArkhamDB, l'identifiant de cette dernière est utilisé si
nécessaire. Les versions de niveaux différents ne sont pas assimilées.
Si un identifiant manque dans les deux sources,
le bouton OCTGN est masqué ; un avertissement signale également une éventuelle
indisponibilité de la source anglaise. Les cartes restent jouables et exportables
en JSON. Pour importer un deck dans l'application de jeu Arkham
Horror, choisissez « File » puis le fichier téléchargé avec « Exporter pour l'application de jeu ».
Ce fichier ne crée pas de lien public ArkhamDB ou arkham.build. L'application
de jeu peut refuser un investigateur ou une carte qu'elle n'implémente pas.

Pour échanger avec Arkham.build sans publier de deck, utilisez « Exporter pour
Arkham.build », puis importez le fichier JSON depuis le menu des decks sur
Arkham.build. C'est une copie, sans historique de campagne. Pour la transférer
vers ArkhamDB, connectez votre compte et utilisez les options de transfert
d'Arkham.build ; une duplication peut être nécessaire.

Dans « Améliorer un deck », choisissez un JSON exporté par Arkham.build pour
importer un deck, y compris privé, sans l'envoyer au portail : le fichier est lu
dans votre navigateur. L'import par identifiant ArkhamDB reste limité aux decks
publics et aux decklists publiées. Les fichiers téléchargés restent sur votre
appareil jusqu'à leur suppression.
Les métadonnées et cartes supplémentaires sont conservées dans le fichier,
mais l'atelier ne prend pas en charge tous les mécanismes particuliers qu'elles
peuvent représenter. Vérifiez le deck dans Arkham.build après l'import.
Les faces de l'investigateur utilisent les images locales ; un message indique
si l'une d'elles est absente. L'option de seconde boîte apparaît sous la boîte de base d'origine, non révisée,
dans son cycle et concerne uniquement celle-ci.
Les signatures et faiblesses choisies sont illustrées lorsqu'une image est disponible.
Pour une faiblesse de la boîte révisée dont l'image manque, l'image de la carte
équivalente de la boîte d'origine est utilisée si elle est disponible.

## Validation et limites

Le moteur arkham.build vérifie chaque proposition avant son affichage, puis
à nouveau lors de sa sélection, ainsi que le deck final et les métadonnées
d'un deck importé. Les contraintes minimales et les cartes requises encore
manquantes restent autorisées pendant la construction. Les erreurs sont affichées
pendant le draft ; l'export d'un deck incomplet ou non conforme demande
confirmation. Un premier filtre reste appliqué : certaines cartes légales,
notamment personnalisables, ne sont pas proposées.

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
Les symboles de collection proviennent de cette même version. La police
Teutonic de Peter Wiegel est distribuée sous licence SIL OFL 1.1 ; sa licence
est fournie dans `Teutonic-OFL.txt`.

## Configuration sur le NAS

La stack utilise les données publiques de l'[API ArkhamDB française](https://fr.arkhamdb.com/api/)
et les métadonnées publiques d'arkham.build. La construction de l'image
nécessite l'accès à GitHub et au registre npm ; le NAS doit pouvoir accéder à
`api.arkham.build` et le navigateur à ArkhamDB. Le NAS relaie uniquement les
requêtes de métadonnées : aucun deck n'est envoyé à arkham.build. Les textes et
illustrations des cartes appartiennent à leurs ayants droit.

La connexion aux comptes est désactivée : les routes d'authentification et de
collection serveur ne sont plus exposées. Le volume existant `accounts-data`
est conservé, sans migration automatique vers le navigateur.

Pour préparer le NAS, dans `.env` ou les variables de la stack Dockhand :

```env
ARKHAM_DRAFT_PORT=3311
ARKHAM_DRAFT_IMAGES_PATH=/volume1/docker/game/arkham-horror/data/img/arkham/fr/cards
```

Dans Dockhand, utiliser ce dépôt, la branche `main` et le fichier
`compose.yaml` à la racine. Renseigner les variables dans Dockhand ou dans
un fichier `.env` local à la stack ; ne pas versionner ce fichier.

Le portail est configuré pour être publié sur
[https://arkham.davops.fr](https://arkham.davops.fr) par Traefik. Le réseau
Docker externe `traefik` doit déjà exister et être partagé avec Traefik, dont
le point d'entrée HTTPS doit s'appeler `websecure` et le résolveur de
certificat `letsencrypt`. Le DNS de `arkham.davops.fr` doit pointer vers
l'adresse publique du serveur et les ports nécessaires doivent être accessibles
à Traefik, notamment pour la validation du certificat Let's Encrypt. Ces
réglages DNS, réseau et Traefik ne sont pas créés par la stack. Le port du
portail reste également accessible en local sur le NAS.

Le dossier des images est monté en lecture seule et doit déjà exister. Les
images de secours du Grimoire ne sont pas enregistrées dans ce dossier. Depuis ce dossier de stack sur le
NAS, construire et démarrer :

```sh
docker compose up -d --build
```

Le volume Docker `accounts-data` des anciens comptes contient des données
privées et ne doit pas être supprimé si elles doivent être conservées. Exportez
également vos decks en fichier : les données du navigateur ne constituent pas
une sauvegarde indépendante.

En cas d'erreur 502 au chargement, consulter `docker compose logs arkham-draft`.
Le proxy vérifie le certificat TLS d'arkham.build ; assurez-vous que le NAS a
accès à l'API et que l'image a été reconstruite après une modification de
`nginx.conf`.

Pour tester le filtre historique depuis un navigateur, servir ce dossier et
ouvrir `tests.html`. Les tests du moteur arkham.build et de son adaptateur sont
exécutés pendant la construction de l'image.

## Utilisation locale avec un serveur d'images existant

Sur Windows, Docker Desktop ne monte pas nécessairement les partages réseau
Windows. Si un serveur local expose déjà les cartes françaises sous
`/img/arkham/fr/cards/<code>.avif`, utilisez plutôt `compose.local.yaml`.
Dans le fichier `.env` local, renseignez son origine HTTP et le port du portail :

```env
ARKHAM_DRAFT_PORT=3311
ARKHAM_DRAFT_IMAGE_ORIGIN=http://ADRESSE-DU-NAS:3310
```

Utilisez une adresse accessible depuis Docker ; les noms en `.local` ne sont pas
toujours résolus dans le conteneur. Démarrez ensuite le portail :

```sh
docker compose -f compose.local.yaml up -d --build
```

Ouvrir `http://127.0.0.1:3311`. Le portail est accessible uniquement depuis
l'ordinateur local. Les images sont relayées depuis le
serveur indiqué, sans copie et sans modification des fichiers originaux.
