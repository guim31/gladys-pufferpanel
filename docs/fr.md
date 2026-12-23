# PufferPanel

Vos serveurs de jeu d'un [PufferPanel](https://www.pufferpanel.com/) dans Gladys : leur état, CPU,
mémoire et joueurs, un interrupteur pour les démarrer et les arrêter, des événements de scène quand
un serveur démarre ou s'arrête de façon inattendue, des actions de scène et un widget de tableau de
bord. À la maison ou sur un serveur loué : l'API est la même.

Testée contre un vrai PufferPanel 3.0.9 (démarrage, arrêt, redémarrage, arrêt forcé, console, un
vrai plantage, les joueurs d'un serveur Minecraft simulé par un faux jeu, pas un vrai). Vos retours sont les bienvenus sur
[GitHub](https://github.com/guim31/gladys-pufferpanel/issues).

## Prérequis

- Gladys Assistant 5.1 ou plus récent.
- **PufferPanel 3** joignable par Gladys (PufferPanel 2 utilise d'autres routes et n'est pas pris en
  charge).
- Un **client OAuth2** de votre compte : dans le panneau, **Compte → Clients OAuth2 → Créer**.
  Notez l'**ID client** et le **secret** : le secret n'est affiché qu'une fois. Le client agit comme
  votre compte : il voit vos serveurs et ceux partagés avec vous, avec vos droits sur chacun
  (consultation, état, statistiques, démarrage, arrêt, arrêt forcé, console).

## Configuration

### Panneau et client

- **Adresse du panneau** : l'adresse que vous ouvrez dans votre navigateur, port compris, par
  exemple `http://192.168.1.20:8080` ou `https://panel.example.com`.
- **ID client** et **Secret client** : le client OAuth2 créé ci-dessus.
- **Accepter un certificat auto-signé** : seulement pour un panneau en HTTPS sans certificat
  public.

Enregistrez : chaque serveur de votre compte apparaît dans l'onglet **Découverte**, prêt à être
ajouté. **Tester la connexion** liste vos serveurs et leur état.

### Pilotage

Démarrer, arrêter et redémarrer sont toujours permis, comme sur le panneau. Deux ordres risqués
sont désactivés par défaut :

- **Autoriser l'arrêt forcé** : tue le processus aussitôt, le jeu perd ce qu'il n'a pas
  sauvegardé.
- **Autoriser les commandes console** : une scène peut alors taper n'importe quelle commande dans la
  console d'un serveur, comme un admin.

### Lectures

- **Intervalle de lecture** : 30 secondes par défaut. Chaque lecture demande au panneau la liste
  des serveurs et, pour chacun, son état ; pour un serveur démarré, aussi son CPU et sa mémoire, les
  nouvelles lignes de sa console et ses joueurs. PufferPanel ne fixe pas de limite de requêtes ; le
  jeton du client est renouvelé toutes les heures.
- **Langue des noms** : des fonctionnalités des appareils et des textes écrits par l'intégration.

## Appareils

Un appareil par serveur, avec :

- **Marche** : un interrupteur. Allumé quand le serveur tourne ou démarre ; l'allumer démarre le
  serveur, l'éteindre l'arrête proprement (la commande d'arrêt de son modèle, jamais un arrêt
  forcé). Après un ordre, l'interrupteur et l'état le montrent aussitôt, jusqu'à ce que le panneau
  le confirme.
- **État** : Démarré, Démarrage, S'arrête, Arrêté, Installation, Injoignable (le panneau ou le nœud
  du serveur ne répond pas).
- **CPU** : comme le panneau le compte, 100 % valant un cœur, affiché jusqu'à 400 %.
- **Mémoire** : la mémoire du processus du serveur, en mégaoctets.
- **Joueurs** : seulement pour un serveur dont le panneau peut interroger les joueurs (un serveur
  Minecraft avec son adresse et son port) ; 0 quand il est arrêté.

Le CPU et la mémoire sont envoyés à Gladys au plus une fois par minute, et aussitôt à un démarrage
ou un arrêt. L'identifiant du serveur, son nœud et son modèle sont dans les paramètres de
l'appareil. Le badge de l'appareil distingue un panneau à la maison d'un panneau sur Internet, et
affiche un point rouge quand le panneau ou le nœud ne répond pas.

## Widget de tableau de bord

**Serveurs de jeu** : sans serveur choisi, une tuile avec les serveurs démarrés et la liste de vos
serveurs avec leur état, CPU, mémoire et joueurs (neuf, puis un compte). Avec un serveur choisi dans
les réglages du widget : son état, son CPU, sa mémoire et ses joueurs, le nom des joueurs, et les
boutons adaptés à son état : **Démarrer**, ou **Redémarrer** et **Arrêter** (avec confirmation).
**Forcer l'arrêt** apparaît quand c'est autorisé dans la configuration et qu'un arrêt tarde. Deux
réglages masquent les boutons (une tablette d'affichage seul) et le nom des joueurs.

## Déclencheurs de scène

Chacun peut se limiter à un serveur, et donne le nom du serveur, son nœud et son appareil.

- **Un serveur de jeu a démarré** : il tourne, après un démarrage, un redémarrage ou un plantage.
- **Un serveur de jeu s'est arrêté de façon inattendue** : son processus s'est terminé sans aucun
  ordre d'arrêt (un plantage), même si le panneau l'a relancé aussitôt (redémarrage automatique
  après plantage). La relance déclenche alors aussi **Un serveur de jeu a démarré**.

Comment c'est reconnu : le panneau écrit dans la console du serveur chaque démarrage, chaque fin et
chaque ordre (arrêt, arrêt forcé, redémarrage), quel qu'en soit l'auteur : Gladys, le panneau, une
tâche planifiée. Une exécution qui se termine sans ordre depuis son démarrage est inattendue. Une
commande d'arrêt tapée dans la console (`stop`, `quit`, `exit`…) compte comme un ordre ; un jeu
arrêté de l'intérieur (un admin en jeu, un plugin) compte comme inattendu. Sans le droit de lire la
console, un arrêt compte comme inattendu sauf s'il vient de Gladys : **Tester la connexion** indique
votre cas.

## Actions de scène

- **Démarrer un serveur de jeu**, **Arrêter un serveur de jeu** (arrêt propre), **Redémarrer un
  serveur de jeu**.
- **Forcer l'arrêt d'un serveur de jeu** : seulement si autorisé dans la configuration.
- **Envoyer une commande console** : seulement si autorisé dans la configuration, à un serveur
  démarré, par exemple `say À table !`.
- **Lire un serveur de jeu** : le lit maintenant et donne aux étapes suivantes s'il tourne, son
  état, son CPU, sa mémoire et ses joueurs, par exemple pour un message ou un « Continuer seulement
  si » sur Démarré.

Un ordre refusé (serveur inconnu, pas démarré, option désactivée, panneau injoignable) affiche sa
raison en rouge.

## Exemples de scènes

- **Le serveur des enfants à l'heure du coucher** : à 21 h les jours d'école, **Envoyer une
  commande console** `say Le serveur s'arrête dans 5 minutes !`, attendre 5 minutes, **Arrêter un
  serveur de jeu**.
- **Alerte de plantage** : déclencheur **Un serveur de jeu s'est arrêté de façon inattendue** →
  m'envoyer un message avec le nom du serveur.
- **Prêt à jouer** : un bouton du tableau de bord démarre le serveur ; déclencheur **Un serveur de
  jeu a démarré** → allumer le bureau en vert et envoyer un message avec le nom du serveur.

## Dépannage

- **« ID client ou secret refusé »** : le client a été supprimé, ou le secret mal recopié : créez un
  nouveau client dans **Compte → Clients OAuth2**.
- **« panneau injoignable »** : vérifiez l'adresse et le port (8080 par défaut) depuis la machine de
  Gladys ; un panneau derrière une page de connexion ne peut pas être lu.
- **« échec HTTPS »** : un panneau en HTTP simple (par défaut) demande une adresse en `http://` ;
  un panneau en HTTPS sans certificat public demande **Accepter un certificat auto-signé**.
- **« introuvable sur le panneau (PufferPanel 3 requis) »** : un PufferPanel 2, ou un serveur
  supprimé.
- **État « Injoignable »** : le panneau répond mais ne joint pas le nœud du serveur.
- **Aucun serveur dans l'onglet Découverte** : votre compte ne voit aucun serveur.
- PufferPanel ignore parfois un démarrage, ou le démarrage d'un redémarrage, envoyé pendant qu'il
  termine encore l'exécution précédente : l'intégration le renvoie une fois, quelques secondes plus
  tard. Si le serveur ne démarre toujours pas, l'état revient à **Arrêté** au bout de 90 secondes.
- Les logs de l'intégration (Intégrations → PufferPanel → Logs) disent ce qui a échoué ;
  `LOG_LEVEL=debug` montre chaque lecture.

## Limites

- Lectures toutes les 30 secondes au mieux : les événements arrivent à la lecture suivante.
- Joueurs seulement là où le panneau peut les interroger (Minecraft) ; les noms sont l'échantillon
  que donne le jeu (12 au plus).
- Jusqu'à 500 serveurs par client.
- Ni fichiers, ni sauvegardes, ni tâches planifiées, ni utilisateurs : le panneau s'en charge.
- Sans lien avec PufferPanel.

## Crédits

PufferPanel est l'œuvre de l'équipe PufferPanel (Apache 2.0). L'API a été lue dans son code source
et vérifiée contre un vrai panneau. Code sous licence Apache 2.0, dans le
[dépôt de l'intégration](https://github.com/guim31/gladys-pufferpanel).
