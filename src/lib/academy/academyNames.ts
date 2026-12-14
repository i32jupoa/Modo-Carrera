export type AcademyNamePool = { first: readonly string[]; last: readonly string[] };

/**
 * Nombres de cantera por nacionalidad.
 *
 * Las claves usan los nombres que devuelve ClubStrategy (inglés) y los que
 * aparecen en el dataset del juego (español). Así la procedencia del club no
 * acaba cayendo siempre en el mismo pool por una traducción perdida.
 */
export const COUNTRY_NAMES: Record<string, AcademyNamePool> = {
  Spain: {
    first: ["Alejandro", "Álvaro", "Adrián", "Álex", "Ander", "Bruno", "Carlos", "Dani", "Diego", "Eric", "Gonzalo", "Hugo", "Iker", "Iván", "Javier", "Joel", "Leo", "Lucas", "Mario", "Martín", "Mateo", "Nicolás", "Pablo", "Sergio", "Unai", "Víctor", "Yeray", "Ángel", "Marcos", "Rodrigo", "Gael", "Pol", "Samu", "Rafa", "Héctor"],
    last: ["García", "Martínez", "Sánchez", "López", "Fernández", "Gómez", "Díaz", "Navarro", "Moreno", "Ruiz", "Torres", "Vázquez", "Ramos", "Gil", "Serrano", "Blanco", "Molina", "Suárez", "Ortega", "Delgado", "Castro", "Ortiz", "Rubio", "Marín", "Sanz", "Iglesias", "Núñez", "Vidal", "Cabrera", "Méndez", "Prieto", "Aguilar", "Rey", "Pascual", "Santana"],
  },
  England: {
    first: ["Arthur", "Alfie", "Archie", "Ben", "Benjamin", "Callum", "Charlie", "Daniel", "Elliot", "Ethan", "Freddie", "George", "Harry", "Harvey", "Henry", "Jack", "Jacob", "James", "Jamie", "Joshua", "Leo", "Liam", "Mason", "Noah", "Oliver", "Oscar", "Reuben", "Samuel", "Theo", "Thomas", "Toby", "William", "Louis", "Harrison", "Finley"],
    last: ["Smith", "Jones", "Brown", "Taylor", "Wilson", "Davies", "Evans", "Thomas", "Roberts", "Walker", "White", "Hall", "Clarke", "Harris", "Lewis", "Young", "Allen", "King", "Wright", "Scott", "Green", "Baker", "Adams", "Nelson", "Carter", "Mitchell", "Turner", "Phillips", "Campbell", "Parker", "Edwards", "Collins", "Stewart", "Morris", "Cooper"],
  },
  France: {
    first: ["Adam", "Antoine", "Arthur", "Baptiste", "Enzo", "Ethan", "Evan", "Gabriel", "Hugo", "Jules", "Léo", "Lucas", "Louis", "Maël", "Mathis", "Nathan", "Noah", "Raphaël", "Rayan", "Sacha", "Théo", "Tom", "Valentin", "Yanis", "Nolan", "Malo", "Axel", "Kylian", "Eliott", "Maxime", "Paul", "Quentin", "Simon", "Arthur", "Noé"],
    last: ["Martin", "Bernard", "Dubois", "Thomas", "Robert", "Richard", "Petit", "Durand", "Leroy", "Moreau", "Simon", "Laurent", "Lefèvre", "Michel", "Garcia", "David", "Bertrand", "Roux", "Vincent", "Fournier", "Morel", "Girard", "André", "Lefebvre", "Mercier", "Dupont", "Lambert", "Bonnet", "François", "Martinez", "Legrand", "Garnier", "Faure", "Rousseau", "Blanc"],
  },
  Germany: {
    first: ["Anton", "Ben", "Emil", "Felix", "Finn", "Florian", "Jonas", "Julian", "Karl", "Leon", "Lennard", "Liam", "Luca", "Max", "Moritz", "Noah", "Niklas", "Paul", "Philipp", "Simon", "Tim", "Tobias", "Tom", "Valentin", "Jan", "Maximilian", "Oskar", "Louis", "Mats", "Jannik", "David", "Henrik", "Nico", "Fabian", "Konstantin"],
    last: ["Müller", "Schmidt", "Schneider", "Fischer", "Weber", "Meyer", "Wagner", "Becker", "Schulz", "Hoffmann", "Koch", "Bauer", "Richter", "Klein", "Wolf", "Schröder", "Neumann", "Schwarz", "Zimmermann", "Braun", "Krüger", "Hofmann", "Hartmann", "Lange", "Schmitt", "Werner", "Schmitz", "Krause", "Meier", "Lehmann", "Huber", "Maier", "Herrmann", "Kaiser", "Fuchs"],
  },
  Italy: {
    first: ["Alessandro", "Andrea", "Antonio", "Davide", "Edoardo", "Emanuele", "Federico", "Filippo", "Francesco", "Gabriele", "Giovanni", "Leonardo", "Lorenzo", "Luca", "Marco", "Matteo", "Mattia", "Niccolò", "Paolo", "Riccardo", "Simone", "Tommaso", "Valerio", "Alberto", "Daniele", "Diego", "Elia", "Michele", "Samuele", "Christian", "Jacopo", "Pietro", "Vincenzo", "Stefano", "Fabio"],
    last: ["Rossi", "Russo", "Ferrari", "Esposito", "Bianchi", "Romano", "Colombo", "Ricci", "Marino", "Greco", "Bruno", "Gallo", "Conti", "De Luca", "Mancini", "Costa", "Giordano", "Rizzo", "Lombardi", "Moretti", "Barbieri", "Fontana", "Santoro", "Mariani", "Rinaldi", "Caruso", "Ferrara", "Galli", "Martini", "Leone", "Longo", "Gentile", "Martinelli", "Vitale", "Serra"],
  },
  Portugal: {
    first: ["Afonso", "André", "António", "Bernardo", "Diogo", "Duarte", "Francisco", "Gonçalo", "Gustavo", "João", "José", "Leonardo", "Martim", "Miguel", "Nuno", "Pedro", "Rafael", "Rodrigo", "Rúben", "Tomás", "Tiago", "Vasco", "Simão", "Guilherme", "Henrique", "Filipe", "Ricardo", "Bruno", "David", "Eduardo"],
    last: ["Silva", "Santos", "Ferreira", "Pereira", "Oliveira", "Costa", "Rodrigues", "Martins", "Sousa", "Fernandes", "Gomes", "Carvalho", "Ribeiro", "Lopes", "Teixeira", "Pinto", "Alves", "Monteiro", "Correia", "Mendes", "Nunes", "Soares", "Vieira", "Antunes", "Fonseca", "Coelho", "Cardoso", "Marques", "Ramos", "Neves"],
  },
  Netherlands: {
    first: ["Daan", "David", "Finn", "Jesse", "Lars", "Luuk", "Milan", "Noud", "Sem", "Stijn", "Teun", "Thijs", "Ties", "Timo", "Wout", "Bram", "Cas", "Dylan", "Jens", "Joep", "Kai", "Koen", "Mats", "Mees", "Rens", "Sven", "Youri", "Lenn", "Ruben", "Mick"],
    last: ["de Jong", "Jansen", "de Vries", "van Dijk", "Bakker", "Visser", "Smit", "Meijer", "Bos", "Mulder", "de Boer", "Kuipers", "van der Meer", "Dekker", "Prins", "Blom", "Hendriks", "Vermeulen", "Koster", "van den Berg", "Vos", "van Leeuwen", "van Beek", "Dijkstra", "van der Linden", "Jacobs", "Willems", "Smeets", "van Dam", "Schouten"],
  },
  "United States": {
    first: ["Aiden", "Alex", "Andrew", "Asher", "Cameron", "Carter", "Cooper", "Eli", "Ethan", "Grayson", "Henry", "Hudson", "Jack", "James", "Jayden", "Liam", "Logan", "Lucas", "Mason", "Michael", "Noah", "Owen", "Parker", "Ryan", "Wyatt", "Caleb", "Connor", "Dylan", "Evan", "Jaxon"],
    last: ["Smith", "Johnson", "Williams", "Brown", "Jones", "Miller", "Davis", "Wilson", "Moore", "Anderson", "Taylor", "Thomas", "Jackson", "White", "Harris", "Martin", "Thompson", "Garcia", "Martinez", "Robinson", "Clark", "Rodriguez", "Lewis", "Lee", "Walker", "Hall", "Allen", "Young", "King", "Wright"],
  },
  Argentina: {
    first: ["Agustín", "Benjamín", "Bruno", "Facundo", "Franco", "Gabriel", "Gonzalo", "Joaquín", "Lautaro", "Leandro", "Lisandro", "Matías", "Máximo", "Nicolás", "Ramiro", "Santiago", "Thiago", "Valentín", "Tomás", "Federico", "Ezequiel", "Alan", "Emiliano", "Ivo", "Nahuel", "Luciano", "Francesco", "Bautista", "Tiziano", "Jeremías"],
    last: ["González", "Rodríguez", "Pérez", "Gómez", "Fernández", "López", "Díaz", "Martínez", "Romero", "Sosa", "Álvarez", "Torres", "Ruiz", "Acosta", "Gutiérrez", "Medina", "Herrera", "Suárez", "Aguirre", "Pereyra", "Molina", "Castro", "Ortiz", "Silva", "Rojas", "Benítez", "Vega", "Navarro", "Cabrera", "Domínguez"],
  },
  Brazil: {
    first: ["Caio", "Davi", "Enzo", "Felipe", "Gabriel", "Guilherme", "Gustavo", "João", "Leonardo", "Lucas", "Matheus", "Miguel", "Murilo", "Pedro", "Rafael", "Samuel", "Thiago", "Vinícius", "Yago", "Arthur", "Bruno", "Danilo", "Diego", "Eduardo", "Henrique", "Igor", "João Pedro", "Luiz", "Renan", "Vitor"],
    last: ["Silva", "Santos", "Oliveira", "Souza", "Costa", "Pereira", "Rodrigues", "Almeida", "Nascimento", "Lima", "Carvalho", "Ferreira", "Gomes", "Martins", "Barbosa", "Ribeiro", "Alves", "Moura", "Teixeira", "Dias", "Correia", "Castro", "Araújo", "Cardoso", "Rocha", "Santana", "Freitas", "Moreira", "Vieira", "Monteiro"],
  },
  Scotland: {
    first: ["Alistair", "Andrew", "Angus", "Callum", "Cameron", "Connor", "Craig", "Duncan", "Ewan", "Finlay", "Fraser", "Hamish", "Jack", "Jamie", "Lewis", "Liam", "Logan", "Ross", "Rory", "Scott", "Sean", "Struan", "Blair", "Calum", "Gavin", "Kieran"],
    last: ["Campbell", "MacDonald", "Stewart", "Murray", "Wilson", "Robertson", "Thomson", "Anderson", "MacLeod", "Scott", "Paterson", "Morrison", "Graham", "Fraser", "Hamilton", "Ferguson", "Duncan", "McLean", "Ross", "Young", "Brown", "Walker", "Mitchell", "Hunter", "Wallace", "Cameron"],
  },
  Belgium: {
    first: ["Arthur", "Bram", "Dries", "Elias", "Emiel", "Jasper", "Jens", "Jonas", "Joren", "Lars", "Louis", "Lucas", "Mats", "Mathis", "Noah", "Raf", "Rayan", "Simon", "Seppe", "Thibaut", "Wout", "Xander", "Yannick", "Milan", "Rune", "Niels"],
    last: ["Peeters", "Janssens", "Maes", "Jacobs", "Mertens", "Willems", "Claes", "Goossens", "De Smet", "De Vos", "Vermeulen", "Vandenberghe", "De Clercq", "De Cock", "Aerts", "Michiels", "Verhoeven", "Vercammen", "Lambrechts", "Hermans", "De Ridder", "Van den Bossche", "De Bruyn", "Dierckx", "Smets", "Coppens"],
  },
  Poland: {
    first: ["Adam", "Antoni", "Bartosz", "Cezary", "Damian", "Filip", "Jakub", "Jan", "Kacper", "Karol", "Krzysztof", "Maciej", "Mateusz", "Michał", "Nikodem", "Oskar", "Piotr", "Szymon", "Tomasz", "Wiktor", "Wojciech", "Fabian", "Igor", "Leon", "Marcel", "Patryk"],
    last: ["Nowak", "Kowalski", "Wiśniewski", "Wójcik", "Kowalczyk", "Kamiński", "Lewandowski", "Zieliński", "Szymański", "Woźniak", "Dąbrowski", "Kozłowski", "Jankowski", "Mazur", "Kwiatkowski", "Krawczyk", "Piotrowski", "Grabowski", "Nowakowski", "Pawłowski", "Michalski", "Król", "Wieczorek", "Wróbel", "Jabłoński", "Adamczyk"],
  },
  Switzerland: {
    first: ["Adrian", "Alain", "Andrin", "Benjamin", "Cédric", "Dario", "Elia", "Fabio", "Felix", "Jan", "Joel", "Jonas", "Julian", "Luca", "Lukas", "Marco", "Matteo", "Noah", "Nils", "Nicolas", "Raphael", "Simon", "Silvan", "Yann", "Tim", "Roman"],
    last: ["Müller", "Meier", "Keller", "Huber", "Schmid", "Frei", "Weber", "Brunner", "Baumann", "Roth", "Steiner", "Gerber", "Graf", "Widmer", "Ziegler", "Bachmann", "Suter", "Zimmermann", "Kaufmann", "Hofmann", "Bucher", "Wenger", "Maurer", "Fischer", "Schneider", "Bieri"],
  },
  Denmark: {
    first: ["Alfred", "Anders", "August", "Benjamin", "Carl", "Christian", "Emil", "Frederik", "Gustav", "Jacob", "Johan", "Jonathan", "Lars", "Magnus", "Malte", "Mikkel", "Morten", "Noah", "Oliver", "Oscar", "Rasmus", "Sebastian", "Søren", "Theodor", "Victor", "William"],
    last: ["Jensen", "Nielsen", "Hansen", "Pedersen", "Andersen", "Christensen", "Larsen", "Sørensen", "Rasmussen", "Jørgensen", "Petersen", "Madsen", "Kristensen", "Olsen", "Thomsen", "Christiansen", "Poulsen", "Johansen", "Møller", "Mortensen", "Knudsen", "Laursen", "Lund", "Holm", "Bang", "Krogh"],
  },
  Sweden: {
    first: ["Alexander", "Albin", "Anton", "Axel", "Elias", "Elliot", "Emil", "Erik", "Felix", "Filip", "Hugo", "Isak", "Johan", "Leo", "Liam", "Ludvig", "Max", "Noah", "Oliver", "Oskar", "Samuel", "Simon", "Theo", "Viktor", "William", "Wilmer"],
    last: ["Andersson", "Johansson", "Karlsson", "Nilsson", "Eriksson", "Larsson", "Olsson", "Persson", "Svensson", "Gustafsson", "Pettersson", "Jonsson", "Jansson", "Hansson", "Bengtsson", "Lindberg", "Lindström", "Jakobsson", "Magnusson", "Olofsson", "Lundberg", "Björk", "Bergström", "Sandberg", "Holmberg", "Lundin"],
  },
  Norway: {
    first: ["Andreas", "Emil", "Elias", "Even", "Felix", "Henrik", "Isak", "Jakob", "Jonas", "Kristian", "Magnus", "Marius", "Mathias", "Noah", "Oskar", "Sander", "Sebastian", "Sindre", "Theodor", "Tobias", "Ulrik", "Vetle", "William", "Aksel", "Oliver", "Lukas"],
    last: ["Hansen", "Johansen", "Olsen", "Larsen", "Andersen", "Pedersen", "Nilsen", "Kristiansen", "Jørgensen", "Karlsen", "Johnsen", "Pettersen", "Eriksen", "Berg", "Haugen", "Hagen", "Johannessen", "Andreassen", "Jacobsen", "Dahl", "Halvorsen", "Lund", "Solberg", "Moen", "Knutsen", "Strand"],
  },
  Austria: {
    first: ["Alexander", "Anton", "Benjamin", "David", "Emil", "Felix", "Florian", "Jakob", "Jonas", "Julian", "Lukas", "Maximilian", "Moritz", "Niklas", "Noah", "Paul", "Philipp", "Simon", "Tobias", "Valentin", "Vincent", "Leon", "Fabian", "Matthias", "Raphael", "Sebastian"],
    last: ["Gruber", "Huber", "Wagner", "Müller", "Pichler", "Steiner", "Moser", "Hofer", "Berger", "Eder", "Fischer", "Schmid", "Winkler", "Mayr", "Schwarz", "Leitner", "Koller", "Brunner", "Wimmer", "Bauer", "Maier", "Egger", "Fuchs", "Lechner", "Wallner", "Schuster"],
  },
  Romania: {
    first: ["Andrei", "Bogdan", "Călin", "David", "Darius", "Denis", "Dragoș", "Eduard", "Gabriel", "Ionuț", "Luca", "Matei", "Mihai", "Rareș", "Radu", "Robert", "Sergiu", "Ștefan", "Vlad", "Victor", "Alexandru", "Cristian", "Florin", "Mario", "Nicolas", "Tudor"],
    last: ["Popescu", "Popa", "Pop", "Ionescu", "Stan", "Dumitru", "Gheorghe", "Stoica", "Radu", "Dobre", "Matei", "Ciobanu", "Marin", "Tudor", "Munteanu", "Mocanu", "Neagu", "Constantin", "Sandu", "Bălan", "Ilie", "Diaconu", "Nistor", "Coman", "Enache", "Florea"],
  },
  "Saudi Arabia": {
    first: ["Abdulrahman", "Abdullah", "Ahmed", "Ali", "Faisal", "Hamza", "Hassan", "Ibrahim", "Khalid", "Majed", "Mohammed", "Nasser", "Omar", "Saad", "Salem", "Sami", "Turki", "Waleed", "Yousef", "Ziyad", "Bader", "Mansour", "Rakan", "Sultan", "Yahya"],
    last: ["Alharbi", "Alqahtani", "Alghamdi", "Alshammari", "Alzahrani", "Aldosari", "Alotaibi", "Almutairi", "Alhassan", "Alasmari", "Almalki", "Alenezi", "Alshehri", "Alsubaie", "Alshahrani", "Alamri", "Alabdullah", "Alfahad", "Alsaeed", "Alrashid", "Alqahtani", "Alghamdi", "Alnasser", "Alrashidi", "Alharthi"],
  },
  Turkey: {
    first: ["Ahmet", "Ali", "Arda", "Baran", "Berk", "Berke", "Can", "Caner", "Emir", "Eren", "Furkan", "Hakan", "Kaan", "Kerem", "Mert", "Mertcan", "Mehmet", "Mustafa", "Oğuz", "Onur", "Ömer", "Sinan", "Taha", "Yiğit", "Yusuf", "Emre"],
    last: ["Yılmaz", "Kaya", "Demir", "Şahin", "Çelik", "Yıldız", "Yıldırım", "Öztürk", "Aydın", "Özdemir", "Arslan", "Doğan", "Kılıç", "Aslan", "Çetin", "Kara", "Koç", "Kurt", "Aksoy", "Polat", "Erdoğan", "Güneş", "Bulut", "Şimşek", "Acar", "Taş"],
  },
  Greece: {
    first: ["Giorgos", "Kostas", "Dimitris", "Nikos", "Yannis", "Christos", "Panagiotis", "Vasilis", "Alexandros", "Michalis", "Andreas", "Spyros", "Thanasis", "Lefteris", "Manolis", "Stelios", "Fotis", "Antonis", "Petros", "Sotiris"],
    last: ["Papadopoulos", "Papadakis", "Georgiou", "Nikolaou", "Dimitriou", "Ioannou", "Christodoulou", "Panagiotopoulos", "Vasileiou", "Antoniou", "Makris", "Kostas", "Papageorgiou", "Theodorou", "Athanasiou", "Karagiannis", "Lazaridis", "Petridis", "Sideris", "Mavros"],
  },
  Czechia: {
    first: ["Jan", "Petr", "Tomáš", "Martin", "Lukáš", "David", "Jakub", "Adam", "Ondřej", "Filip", "Michal", "Vojtěch", "Matěj", "Daniel", "Dominik", "Štěpán", "Václav", "Patrik", "Radek", "Marek"],
    last: ["Novák", "Svoboda", "Novotný", "Dvořák", "Černý", "Procházka", "Kučera", "Veselý", "Horák", "Němec", "Pokorný", "Marek", "Pospíšil", "Hájek", "Král", "Jelínek", "Růžička", "Beneš", "Fiala", "Sedláček"],
  },
  Ukraine: {
    first: ["Oleksandr", "Andriy", "Dmytro", "Serhiy", "Volodymyr", "Mykola", "Ivan", "Petro", "Yuriy", "Vasyl", "Bohdan", "Taras", "Roman", "Oleh", "Ihor", "Maksym", "Artem", "Denys", "Vitaliy", "Yaroslav"],
    last: ["Shevchenko", "Kovalenko", "Bondarenko", "Tkachenko", "Kovalchuk", "Kravchenko", "Oliynyk", "Shevchuk", "Polishchuk", "Lysenko", "Melnyk", "Koval", "Boyko", "Savchenko", "Rudenko", "Moroz", "Petrenko", "Klymenko", "Pavlenko", "Vasylenko"],
  },
  Croatia: {
    first: ["Luka", "Ivan", "Marko", "Ante", "Josip", "Mateo", "Filip", "Dominik", "Lovro", "Bruno", "Karlo", "Nikola", "Tomislav", "Marin", "Dino", "Antonio", "Šime", "Frane", "Stipe", "Borna"],
    last: ["Horvat", "Kovačević", "Babić", "Marić", "Jurić", "Kovačić", "Vuković", "Novak", "Knežević", "Marković", "Petrović", "Matić", "Tomić", "Pavlović", "Božić", "Blažević", "Grgić", "Šimić", "Radić", "Vidović"],
  },
  Cyprus: {
    first: ["Andreas", "Christos", "Georgios", "Marios", "Demetris", "Michalis", "Nikos", "Panayiotis", "Stelios", "Kyriakos", "Constantinos", "Savvas", "Charalambos", "Elias", "Loizos", "Petros", "Antonis", "Yiannis", "Marios", "Stavros"],
    last: ["Christodoulou", "Georgiou", "Ioannou", "Michael", "Nicolaou", "Papadopoulos", "Andreou", "Constantinou", "Demetriou", "Kyriakou", "Charalambous", "Savva", "Petrou", "Antoniou", "Loizou", "Stavrou", "Elias", "Mavrou", "Kleanthous", "Theodorou"],
  },
  Hungary: {
    first: ["Bence", "Máté", "Dániel", "Balázs", "Ádám", "Péter", "Gábor", "Tamás", "Zoltán", "Attila", "Csaba", "László", "István", "János", "Ferenc", "Norbert", "Roland", "Szabolcs", "Dávid", "Martin"],
    last: ["Nagy", "Kovács", "Tóth", "Szabó", "Horváth", "Varga", "Kiss", "Molnár", "Németh", "Farkas", "Balogh", "Papp", "Takács", "Juhász", "Lakatos", "Mészáros", "Oláh", "Simon", "Rácz", "Fekete"],
  },
  Ireland: {
    first: ["Jack", "Sean", "Conor", "Cian", "Oisin", "Darragh", "Fionn", "Adam", "Luke", "James", "Daniel", "Michael", "Patrick", "Ryan", "Aaron", "Callum", "Evan", "Jamie", "Shane", "Colm"],
    last: ["Murphy", "Kelly", "O'Sullivan", "Walsh", "Smith", "O'Brien", "Byrne", "Ryan", "O'Connor", "O'Neill", "O'Reilly", "Doyle", "McCarthy", "Gallagher", "O'Doherty", "Kennedy", "Lynch", "Murray", "Quinn", "Moore"],
  },
  Mexico: {
    first: ["Santiago", "Mateo", "Sebastián", "Leonardo", "Matías", "Emiliano", "Diego", "Alejandro", "Fernando", "Carlos", "Miguel", "Javier", "Ricardo", "Eduardo", "Andrés", "Hugo", "Óscar", "Raúl", "Iván", "Alan"],
    last: ["Hernández", "García", "Martínez", "López", "González", "Pérez", "Rodríguez", "Sánchez", "Ramírez", "Cruz", "Flores", "Gómez", "Morales", "Vázquez", "Jiménez", "Reyes", "Díaz", "Torres", "Gutiérrez", "Chávez"],
  },
  Colombia: {
    first: ["Santiago", "Juan", "Sebastián", "Alejandro", "Daniel", "Andrés", "Camilo", "Felipe", "Nicolás", "Mateo", "Samuel", "David", "Carlos", "Jhon", "Kevin", "Brayan", "Yerson", "Jader", "Deiber", "Luis"],
    last: ["Rodríguez", "Gómez", "González", "Martínez", "García", "López", "Hernández", "Pérez", "Sánchez", "Ramírez", "Torres", "Flores", "Rivera", "Vargas", "Castillo", "Ortiz", "Moreno", "Jiménez", "Herrera", "Medina"],
  },
  Chile: {
    first: ["Benjamín", "Vicente", "Matías", "Agustín", "Joaquín", "Tomás", "Maximiliano", "Lucas", "Gabriel", "Felipe", "Diego", "Cristóbal", "Ignacio", "Bastián", "Damián", "Yerko", "Bruno", "Renato", "Alonso", "Martín"],
    last: ["González", "Muñoz", "Rojas", "Díaz", "Pérez", "Soto", "Contreras", "Silva", "Martínez", "Sepúlveda", "Morales", "Rodríguez", "López", "Fuentes", "Hernández", "Torres", "Araya", "Flores", "Espinoza", "Valenzuela"],
  },
  Ecuador: {
    first: ["Mateo", "Santiago", "Sebastián", "Matías", "Gabriel", "Alejandro", "Daniel", "David", "Carlos", "Luis", "José", "Juan", "Bryan", "Kevin", "Jordy", "Anthony", "Kendry", "Moisés", "Piero", "Ángel"],
    last: ["Zambrano", "Mendoza", "Vera", "Macías", "Cedeño", "Intriago", "Moreira", "Bravo", "Loor", "Palma", "Chávez", "Guerrero", "Ortiz", "Castillo", "Reyes", "Flores", "Torres", "Vargas", "Herrera", "Medina"],
  },
  Uruguay: {
    first: ["Santiago", "Mateo", "Benjamín", "Felipe", "Joaquín", "Tomás", "Lucas", "Bruno", "Facundo", "Agustín", "Nicolás", "Federico", "Rodrigo", "Maximiliano", "Diego", "Gonzalo", "Nahuel", "Brian", "Kevin", "Alan"],
    last: ["Rodríguez", "González", "Pérez", "Fernández", "Martínez", "García", "López", "Silva", "Sosa", "Pereira", "Acosta", "Suárez", "Torres", "Viera", "Méndez", "Ramos", "Cabrera", "Ferreira", "Machado", "Olivera"],
  },
  Paraguay: {
    first: ["Santiago", "Mateo", "Benjamín", "Thiago", "Lucas", "Gabriel", "Alejandro", "Daniel", "Carlos", "Luis", "José", "Juan", "Miguel", "Óscar", "Derlis", "Julio", "Ángel", "Richard", "Hugo", "Fabian"],
    last: ["González", "Benitez", "Martínez", "López", "Giménez", "Vera", "Duarte", "Villalba", "Fernández", "Ramírez", "Acosta", "Ojeda", "Rojas", "Caballero", "Núñez", "Ayala", "Benítez", "Cardozo", "Ferreira", "Gauto"],
  },
  "South Korea": {
    first: ["Min-jun", "Seo-jun", "Do-yun", "Ye-jun", "Si-woo", "Ha-jun", "Ji-ho", "Jun-seo", "Hyun-woo", "Tae-yang", "Dong-hyun", "Sang-min", "Jae-in", "Woo-jin", "Kyung-min", "Seung-hyun", "Chan-woo", "Young-jae", "In-beom", "Hee-chan"],
    last: ["Kim", "Lee", "Park", "Choi", "Jung", "Kang", "Cho", "Yoon", "Jang", "Lim", "Han", "Shin", "Seo", "Kwon", "Hwang", "Ahn", "Song", "Hong", "Yang", "Bae"],
  },
  China: {
    first: ["Wei", "Lei", "Yang", "Tao", "Chao", "Jie", "Bin", "Feng", "Kai", "Hao", "Jun", "Peng", "Qiang", "Dong", "Bo", "Rui", "Xin", "Yong", "Gang", "Ming"],
    last: ["Wang", "Li", "Zhang", "Liu", "Chen", "Yang", "Huang", "Zhao", "Wu", "Zhou", "Xu", "Sun", "Hu", "Zhu", "Gao", "Lin", "He", "Guo", "Ma", "Luo"],
  },
  Australia: {
    first: ["Jack", "Oliver", "Noah", "William", "Leo", "Lucas", "Henry", "Charlie", "Thomas", "James", "Alexander", "Ethan", "Mason", "Logan", "Liam", "Cooper", "Hudson", "Archie", "Harrison", "Lachlan"],
    last: ["Smith", "Jones", "Williams", "Brown", "Wilson", "Taylor", "Johnson", "White", "Martin", "Anderson", "Thompson", "Nguyen", "Thomas", "Walker", "Harris", "Lee", "Ryan", "Robinson", "Kelly", "King"],
  },
  India: {
    first: ["Aarav", "Vivaan", "Aditya", "Arjun", "Sai", "Reyansh", "Krishna", "Ishaan", "Rohan", "Kabir", "Anirudh", "Vikram", "Rahul", "Amit", "Sunil", "Manvir", "Lallian", "Suresh", "Brandon", "Liston"],
    last: ["Sharma", "Verma", "Patel", "Reddy", "Nair", "Iyer", "Khan", "Singh", "Kumar", "Das", "Bose", "Chatterjee", "Mukherjee", "Pillai", "Menon", "Rao", "Shetty", "Hegde", "Pawar", "Jadhav"],
  },
  Japan: {
    first: ["Haruto", "Sota", "Yuto", "Hinata", "Riku", "Kaito", "Ren", "Sora", "Yuki", "Daiki", "Sho", "Takumi", "Koki", "Ryota", "Shun", "Yusuke", "Kazuki", "Hiroki", "Naoki", "Tsubasa"],
    last: ["Sato", "Suzuki", "Takahashi", "Tanaka", "Watanabe", "Yamamoto", "Nakamura", "Kobayashi", "Ito", "Kato", "Yoshida", "Yamada", "Sasaki", "Yamaguchi", "Matsumoto", "Inoue", "Kimura", "Hayashi", "Shimizu", "Mori"],
  },
  Peru: {
    first: ["Santiago", "Mateo", "Sebastián", "Leonardo", "Matías", "Diego", "Alejandro", "Gabriel", "Daniel", "Carlos", "Luis", "José", "Juan", "Miguel", "Paolo", "André", "Christian", "Yoshimar", "Renato", "Bryan"],
    last: ["Quispe", "Flores", "Sánchez", "Rodríguez", "García", "Rojas", "Díaz", "Torres", "Vargas", "Castillo", "Mendoza", "Chávez", "Huamán", "Paredes", "Salazar", "Delgado", "Aguilar", "Herrera", "Medina", "Castro"],
  },
  Bolivia: {
    first: ["Santiago", "Mateo", "Sebastián", "Leonardo", "Matías", "Diego", "Alejandro", "Gabriel", "Daniel", "Carlos", "Luis", "José", "Juan", "Miguel", "Marcelo", "Henry", "Rodrigo", "Bruno", "Jaume", "Ramiro"],
    last: ["Mamani", "Condori", "Quispe", "Flores", "Rojas", "Vargas", "Torres", "Castillo", "Mendoza", "Chávez", "Gutiérrez", "Fernández", "Rodríguez", "González", "Martínez", "López", "Pérez", "Sánchez", "Ramírez", "Cruz"],
  },
  Venezuela: {
    first: ["Santiago", "Mateo", "Sebastián", "Leonardo", "Matías", "Diego", "Alejandro", "Gabriel", "Daniel", "Carlos", "Luis", "José", "Juan", "Miguel", "Salomón", "Yeferson", "Tomás", "Darwin", "Cristian", "Jefferson"],
    last: ["Rodríguez", "González", "Pérez", "Hernández", "Martínez", "García", "López", "Torres", "Flores", "Rivera", "Vargas", "Castillo", "Ortiz", "Moreno", "Jiménez", "Herrera", "Medina", "Castro", "Rojas", "Guerrero"],
  },
};

const ALIASES: Record<string, string> = {
  España: "Spain",
  Inglaterra: "England",
  Francia: "France",
  Alemania: "Germany",
  Italia: "Italy",
  Portugal: "Portugal",
  "Países Bajos": "Netherlands",
  Holanda: "Netherlands",
  Argentina: "Argentina",
  Brasil: "Brazil",
  "Estados Unidos": "United States",
  "EE.UU.": "United States",
  Escocia: "Scotland",
  Bélgica: "Belgium",
  Polonia: "Poland",
  Suiza: "Switzerland",
  Dinamarca: "Denmark",
  Suecia: "Sweden",
  Noruega: "Norway",
  Austria: "Austria",
  Rumanía: "Romania",
  Turquía: "Turkey",
  "Arabia Saudí": "Saudi Arabia",
  "Grecia": "Greece",
  "Chequia": "Czechia",
  "Ucrania": "Ukraine",
  "Croacia": "Croatia",
  "Chipre": "Cyprus",
  "Hungría": "Hungary",
  "Irlanda": "Ireland",
  "México": "Mexico",
  "Colombia": "Colombia",
  "Chile": "Chile",
  "Ecuador": "Ecuador",
  "Uruguay": "Uruguay",
  "Paraguay": "Paraguay",
  "Corea del Sur": "South Korea",
  "China": "China",
  "Australia": "Australia",
  "India": "India",
  "Japón": "Japan",
  "Perú": "Peru",
  "Bolivia": "Bolivia",
  "Venezuela": "Venezuela",
};

export function academyCountryKey(country: string): string {
  return ALIASES[country] ?? country;
}

const DISPLAY_NAMES: Record<string, string> = {
  Spain: "España",
  England: "Inglaterra",
  France: "Francia",
  Germany: "Alemania",
  Italy: "Italia",
  Portugal: "Portugal",
  Netherlands: "Países Bajos",
  "United States": "Estados Unidos",
  Argentina: "Argentina",
  Brazil: "Brasil",
  Scotland: "Escocia",
  Belgium: "Bélgica",
  Poland: "Polonia",
  Switzerland: "Suiza",
  Denmark: "Dinamarca",
  Sweden: "Suecia",
  Norway: "Noruega",
  Austria: "Austria",
  Romania: "Rumanía",
  Turkey: "Turquía",
  "Saudi Arabia": "Arabia Saudí",
  Greece: "Grecia",
  Czechia: "Chequia",
  Ukraine: "Ucrania",
  Croatia: "Croacia",
  Cyprus: "Chipre",
  Hungary: "Hungría",
  Ireland: "Irlanda",
  Mexico: "México",
  Colombia: "Colombia",
  Chile: "Chile",
  Ecuador: "Ecuador",
  Uruguay: "Uruguay",
  Paraguay: "Paraguay",
  "South Korea": "Corea del Sur",
  China: "China",
  Australia: "Australia",
  India: "India",
  Japan: "Japón",
  Peru: "Perú",
  Bolivia: "Bolivia",
  Venezuela: "Venezuela",
};

export function academyCountryLabel(country: string): string {
  const key = academyCountryKey(country);
  return DISPLAY_NAMES[key] ?? country;
}

export function getAcademyNamePool(country: string): AcademyNamePool {
  return COUNTRY_NAMES[academyCountryKey(country)] ?? COUNTRY_NAMES.Spain;
}
