import type { AnimalName } from "./animal-names.ts";
import type {
  AnimalKindId,
  Bundle,
  CropId,
  MixtureId,
  PersonId,
  RecipeId,
  TreatId,
} from "./goods.ts";
import { same, type Localized } from "./language.ts";

/** The story as a list of steps. Each one ends when its task is done. */

export type Newcomer = {
  name: AnimalName;
  kind: AnimalKindId;
  /** Which of the bodies every animal style draws. */
  character: number;
  likes: TreatId;
};

export const newcomers = {
  biscuit: { name: "Biscuit", kind: "sheep", character: 0, likes: "clover" },
  pebble: { name: "Pebble", kind: "sheep", character: 5, likes: "apple" },
  duchess: { name: "Duchess", kind: "alpaca", character: 1, likes: "apple" },
  earl: { name: "Earl", kind: "alpaca", character: 3, likes: "clover" },
  pepper: { name: "Pepper", kind: "alpaca", character: 5, likes: "carrot" },
  puff: { name: "Puff", kind: "angora", character: 0, likes: "carrot" },
  nettle: { name: "Nettle", kind: "angora", character: 1, likes: "clover" },
  thimble: { name: "Thimble", kind: "angora", character: 2, likes: "apple" },
  bramble: { name: "Bramble", kind: "goat", character: 0, likes: "carrot" },
  professor: { name: "Professor", kind: "goat", character: 1, likes: "clover" },
  clementine: { name: "Clementine", kind: "goat", character: 3, likes: "apple" },
} as const satisfies Record<string, Newcomer>;

export type NewcomerId = keyof typeof newcomers;

export type Spot = { id: string; name: Localized; found: Localized };

/** A colour somebody asks for in words; the player finds the two dyes. */
export type WantedColor = { id: MixtureId; wish: Localized; found: Localized };

export type Task =
  | { kind: "read"; button: Localized }
  | { kind: "tend"; animal: AnimalKindId; count: number }
  | { kind: "deliver"; to: PersonId; goods: Bundle }
  | { kind: "help"; count: number }
  | { kind: "befriend"; animals: readonly NewcomerId[] }
  | { kind: "search"; spots: readonly Spot[] }
  | { kind: "pick"; crops: readonly CropId[]; count: number }
  | { kind: "mix"; colors: readonly WantedColor[] }
  | { kind: "make"; recipe: RecipeId }
  | { kind: "wait"; seconds: number }
  | { kind: "end" };

export type Step = {
  id: string;
  chapter: 1 | 2 | 3 | 4 | 5 | 6;
  title: Localized;
  text: Localized;
  /** Who wrote it, when it is a letter. */
  from?: Localized;
  task: Task;
  /** What happens as the step begins: animals that come home, or shy ones that appear. */
  arrive?: readonly NewcomerId[];
  shy?: readonly NewcomerId[];
  /** A panel of the tapestry comes home when the step ends. */
  panel?: Localized;
};

export const chapters = [
  { number: 1, title: { en: "The Empty Barn", de: "Die leere Scheune" } },
  { number: 2, title: { en: "The Proud Alpacas", de: "Die stolzen Alpakas" } },
  { number: 3, title: { en: "The Angora Revolution", de: "Die Angora-Revolution" } },
  { number: 4, title: { en: "The Colour of the River", de: "Die Farbe des Flusses" } },
  { number: 5, title: { en: "Up on the Pass", de: "Oben auf dem Pass" } },
  { number: 6, title: { en: "The Last Thread", de: "Der letzte Faden" } },
] as const;

/** One panel for every chapter. */
export const tapestrySize = 6;

export const story: readonly Step[] = [
  {
    id: "nana",
    chapter: 1,
    title: { en: "A letter on the kitchen table", de: "Ein Brief auf dem Küchentisch" },
    from: { en: "Nana", de: "Oma" },
    text: {
      en: "My dear, if you are reading this, the farm is yours. Mind the gate, it sticks. My tapestry hangs in the barn, or what is left of it. I gave its panels away, one to each friend who needed a piece of home. I think it is time they met again. PS: Biscuit stayed. That sheep will pretend not to be pleased to see you.",
      de: "Mein Schatz, wenn du das hier liest, gehört der Hof dir. Vorsicht mit dem Tor, es klemmt. Mein Wandteppich hängt in der Scheune, oder was davon übrig ist. Seine Bilder habe ich verschenkt, eins an jeden, der ein Stück Zuhause brauchte. Ich finde, es wird Zeit, dass sie sich wiedersehen. PS: Keks ist geblieben. Das Schaf wird so tun, als würde es sich nicht über dich freuen.",
    },
    task: { kind: "read", button: { en: "Open the gate", de: "Tor öffnen" } },
  },
  {
    id: "biscuit",
    chapter: 1,
    title: { en: "One very round sheep", de: "Ein sehr rundes Schaf" },
    text: {
      en: "Biscuit has not been shorn since spring and can no longer see where the grass is. The shears still hang by the door.",
      de: "Keks wurde seit dem Frühling nicht geschoren und sieht nicht mehr, wo das Gras ist. Die Schere hängt noch neben der Tür.",
    },
    task: { kind: "tend", animal: "sheep", count: 1 },
    arrive: ["biscuit"],
  },
  {
    id: "scarf",
    chapter: 1,
    title: { en: "The post must go through", de: "Die Post muss ankommen" },
    text: {
      en: "Pim leans on the gate, blue around the nose. “Your Nana always promised me a scarf. Said she would get round to it.” There is wool now, and her needles are where she left them.",
      de: "Pim lehnt am Tor, blau um die Nase. „Deine Oma hat mir immer einen Schal versprochen. Sie käme schon noch dazu, hat sie gesagt.“ Wolle ist jetzt da, und die Nadeln liegen noch dort, wo Oma sie hingelegt hat.",
    },
    task: { kind: "deliver", to: "pim", goods: { scarf: 1 } },
  },
  {
    id: "neighbours",
    chapter: 1,
    title: { en: "Word gets around", de: "Das spricht sich herum" },
    text: {
      en: "Pim wears the scarf on the whole round and tells everyone where it came from. By noon there are letters in the box, and Pebble is back from Pim’s garden. “Ate my roses,” says Pim. “Yours again.”",
      de: "Pim trägt den Schal auf der ganzen Runde und erzählt allen, woher er kommt. Mittags liegen Briefe im Kasten, und Kiesel ist aus Pims Garten zurück. „Hat meine Rosen gefressen“, sagt Pim. „Gehört wieder dir.“",
    },
    task: { kind: "help", count: 4 },
    arrive: ["pebble"],
  },
  {
    id: "satchel",
    chapter: 1,
    title: { en: "A hole in the satchel", de: "Ein Loch in der Tasche" },
    text: {
      en: "Letters keep falling out of Pim’s bag. Three granny squares should patch it nicely.",
      de: "Aus Pims Tasche fallen ständig Briefe. Drei Häkelquadrate sollten das Loch gut flicken.",
    },
    task: { kind: "deliver", to: "pim", goods: { "granny-square": 3 } },
    panel: { en: "The Long Road", de: "Der lange Weg" },
  },
  {
    id: "first-panel",
    chapter: 1,
    title: { en: "The lining", de: "Das Taschenfutter" },
    text: {
      en: "The old lining comes out in one piece: a winding road, a gate, and a tiny figure with a bag, all in wool. “She sewed that in the winter my knee went,” says Pim. “So I would always find the way home. I never knew it was part of something.” The first panel is back in the barn.",
      de: "Das alte Futter löst sich in einem Stück: ein gewundener Weg, ein Tor und eine winzige Gestalt mit Tasche, alles aus Wolle. „Das hat sie in dem Winter genäht, als mein Knie nicht mehr wollte“, sagt Pim. „Damit ich immer nach Hause finde. Ich wusste nie, dass es zu etwas gehört.“ Das erste Bild ist zurück in der Scheune.",
    },
    task: { kind: "read", button: { en: "Hang it up", de: "Aufhängen" } },
  },
  {
    id: "hill",
    chapter: 2,
    title: { en: "Three shapes on the hill", de: "Drei Gestalten auf dem Hügel" },
    from: same("Otto"),
    text: {
      en: "Your Nana’s alpacas have been living wild behind my inn. They let nobody near. The tall one spat in my soup, and I must say, from an impressive distance. Perhaps they would come home for somebody with good manners and a full pocket.",
      de: "Die Alpakas deiner Oma leben wild hinter meinem Gasthaus. Sie lassen niemanden heran. Das große hat mir in die Suppe gespuckt, und zwar, das muss ich zugeben, aus beachtlicher Entfernung. Vielleicht kämen sie mit jemandem nach Hause, der gute Manieren und volle Taschen hat.",
    },
    task: { kind: "read", button: { en: "Fill your pockets", de: "Taschen füllen" } },
  },
  {
    id: "manners",
    chapter: 2,
    title: { en: "Good manners", de: "Gute Manieren" },
    text: {
      en: "Duchess, Earl and Pepper watch you from the far side of the pasture. Offer them treats. Each has a favourite and will let you know, one way or another, when you get it wrong.",
      de: "Gräfin, Baron und Pfeffer beobachten dich vom anderen Ende der Weide. Biete ihnen Leckerli an. Jedes hat eine Lieblingssorte und lässt dich auf die eine oder andere Art wissen, wenn du danebenliegst.",
    },
    task: { kind: "befriend", animals: ["duchess", "earl", "pepper"] },
    shy: ["duchess", "earl", "pepper"],
  },
  {
    id: "alpaca-wool",
    chapter: 2,
    title: { en: "Softer than it looks", de: "Weicher, als es aussieht" },
    text: {
      en: "Duchess has decided that you may cut her hair. She will be watching your work in the water trough.",
      de: "Gräfin hat beschlossen, dass du ihr die Haare schneiden darfst. Sie wird dein Werk in der Wassertränke begutachten.",
    },
    task: { kind: "tend", animal: "alpaca", count: 3 },
  },
  {
    id: "inn-letters",
    chapter: 2,
    title: { en: "The talk of the inn", de: "Das Gespräch im Gasthaus" },
    text: {
      en: "Nana’s pattern book has a chapter on alpaca: sweaters and blankets, with notes in the margin. “Otto runs warm. Brandt never admits he is cold.” The whole inn wants one.",
      de: "In Omas Musterbuch gibt es ein Kapitel über Alpaka: Pullover und Decken, mit Notizen am Rand. „Otto ist immer warm. Brandt gibt nie zu, dass ihm kalt ist.“ Das ganze Gasthaus möchte etwas davon.",
    },
    task: { kind: "help", count: 6 },
  },
  {
    id: "stove",
    chapter: 2,
    title: { en: "The stove gives up", de: "Der Ofen gibt auf" },
    text: {
      en: "The stove at the inn went out with a cough and will not start again until the smith is back. Otto has a full house tonight.",
      de: "Der Ofen im Gasthaus ist mit einem Husten ausgegangen und springt erst wieder an, wenn der Schmied zurück ist. Otto hat heute Abend volles Haus.",
    },
    task: { kind: "deliver", to: "otto", goods: { sweater: 1, blanket: 1 } },
    panel: { en: "The Warm Window", de: "Das warme Fenster" },
  },
  {
    id: "second-panel",
    chapter: 2,
    title: { en: "The tablecloth", de: "Die Tischdecke" },
    text: {
      en: "With the guests wrapped up, Otto clears the big table and stops. Under forty years of soup there is a window, golden with light, and snow all around it. “She brought it the night we opened,” says Otto. “Nobody had come. So she sat down and ordered everything.” The second panel goes home, after a wash.",
      de: "Als alle Gäste warm eingepackt sind, räumt Otto den großen Tisch ab und hält inne. Unter vierzig Jahren Suppe leuchtet golden ein Fenster, und ringsum liegt Schnee. „Das hat sie am Abend der Eröffnung mitgebracht“, sagt Otto. „Niemand war gekommen. Also hat sie sich hingesetzt und alles bestellt.“ Das zweite Bild kommt nach Hause, nach einer Wäsche.",
    },
    task: { kind: "read", button: { en: "Hang it up", de: "Aufhängen" } },
  },
  {
    id: "carrots",
    chapter: 3,
    title: { en: "A mystery among the carrots", de: "Rätsel im Karottenbeet" },
    from: same("Marta"),
    text: {
      en: "Something ate my carrots again. Only the best ones. It left this on the fence. Softest thing I ever touched. I am not even angry, I would just like to know. Yours, puzzled, Marta",
      de: "Etwas hat schon wieder meine Karotten gefressen. Nur die besten. Das hier hing danach am Zaun. So etwas Weiches habe ich noch nie angefasst. Ich bin nicht einmal böse, ich wüsste es nur gern. Ratlose Grüße, Marta",
    },
    task: { kind: "read", button: { en: "Follow the trail", de: "Der Spur folgen" } },
  },
  {
    id: "tracks",
    chapter: 3,
    title: { en: "Very small footprints", de: "Sehr kleine Fußspuren" },
    text: {
      en: "The trail runs across your own meadow. Look around for what the visitor left behind.",
      de: "Die Spur führt quer über deine eigene Wiese. Sieh nach, was der Besuch zurückgelassen hat.",
    },
    task: {
      kind: "search",
      spots: [
        {
          id: "trees",
          name: { en: "Under the trees", de: "Unter den Bäumen" },
          found: {
            en: "A tuft of white fluff on the bark, at about the height of your knee.",
            de: "Ein Büschel weißer Flaum an der Rinde, ungefähr auf Höhe deiner Knie.",
          },
        },
        {
          id: "far-side",
          name: { en: "On the far side", de: "Am anderen Ende" },
          found: {
            en: "Half a carrot. The other half was clearly better.",
            de: "Eine halbe Karotte. Die andere Hälfte war eindeutig besser.",
          },
        },
        {
          id: "yarn-ball",
          name: { en: "Beside the yarn ball", de: "Neben dem Wollknäuel" },
          found: {
            en: "Footprints: two long, two short, then nothing for a whole metre. It hops.",
            de: "Fußspuren: zwei lange, zwei kurze, dann einen ganzen Meter lang nichts. Es hoppelt.",
          },
        },
        {
          id: "flowers",
          name: { en: "Among the flowers", de: "Zwischen den Blumen" },
          found: {
            en: "A small hole, warm inside. Two eyes look back at you and are gone.",
            de: "Ein kleines Loch, innen warm. Zwei Augen sehen dich an und sind wieder weg.",
          },
        },
      ],
    },
  },
  {
    id: "soft-bed",
    chapter: 3,
    title: { en: "A soft place to land", de: "Ein weiches Plätzchen" },
    text: {
      en: "Marta comes over and looks at the hole for a long time. “It is only cold,” she says. “Make it a bed, and then leave it in peace.”",
      de: "Marta kommt herüber und betrachtet lange das Loch. „Da ist nur jemandem kalt“, sagt sie. „Mach ihm ein Bett, und dann lass es in Ruhe.“",
    },
    task: { kind: "deliver", to: "marta", goods: { "granny-square": 2, blanket: 1 } },
  },
  {
    id: "night",
    chapter: 3,
    title: { en: "Leave it in peace", de: "Lass es in Ruhe" },
    text: {
      en: "The bed lies by the hole with a carrot on top. Nothing to do now but go about your day. You may even close the gate and come back later.",
      de: "Das Bett liegt neben dem Loch, obendrauf eine Karotte. Mehr kannst du jetzt nicht tun. Kümmere dich um deinen Tag, oder mach das Tor zu und komm später wieder.",
    },
    task: { kind: "wait", seconds: 120 },
  },
  {
    id: "puff",
    chapter: 3,
    title: { en: "A cloud with ears", de: "Eine Wolke mit Ohren" },
    text: {
      en: "The carrot is gone. In the middle of the bed sits a ball of the finest wool you have ever seen, and it is breathing. It is an angora bunny. Nobody has seen one in the valley since your Nana was young. No shears for this one: take the brush, and take your time.",
      de: "Die Karotte ist weg. Mitten im Bett sitzt ein Ball aus der feinsten Wolle, die du je gesehen hast, und er atmet. Es ist ein Angorakaninchen. Seit Oma jung war, hat im Tal niemand mehr eines gesehen. Hier hilft keine Schere: Nimm die Bürste und lass dir Zeit.",
    },
    task: { kind: "tend", animal: "angora", count: 1 },
    arrive: ["puff"],
  },
  {
    id: "burrow",
    chapter: 3,
    title: { en: "Two more pairs of eyes", de: "Noch zwei Augenpaare" },
    text: {
      en: "Puff was not alone. Nettle and Thimble have come out to see what the brushing is about. They are shy, and they have opinions about treats.",
      de: "Flocke war nicht allein. Nessel und Fingerhut sind herausgekommen, um zu sehen, was es mit dem Bürsten auf sich hat. Sie sind scheu, und bei Leckerli haben sie ihre eigene Meinung.",
    },
    task: { kind: "befriend", animals: ["nettle", "thimble"] },
    shy: ["nettle", "thimble"],
  },
  {
    id: "mitten-letters",
    chapter: 3,
    title: { en: "Everybody wants mittens", de: "Alle wollen Fäustlinge" },
    text: {
      en: "Marta tried on the first pair of angora mittens and refused to take them off to shake hands. Now everyone has read about it, because Pim cannot keep a secret on a round of nineteen houses.",
      de: "Marta hat das erste Paar Angorafäustlinge anprobiert und wollte es nicht einmal zum Händeschütteln ausziehen. Inzwischen wissen es alle, denn Pim kann auf einer Runde mit neunzehn Häusern kein Geheimnis für sich behalten.",
    },
    task: { kind: "help", count: 8 },
  },
  {
    id: "marta-gift",
    chapter: 3,
    title: { en: "Cold hands, early mornings", de: "Kalte Hände, früher Morgen" },
    text: {
      en: "Marta is up before the sun to plant next year’s carrots. She has added a row. “For the visitors,” she says, and looks elsewhere.",
      de: "Marta ist vor der Sonne auf, um die Karotten fürs nächste Jahr zu säen. Eine Reihe ist dazugekommen. „Für den Besuch“, sagt sie und schaut woandershin.",
    },
    task: { kind: "deliver", to: "marta", goods: { mittens: 2, scarf: 1 } },
    panel: { en: "The Night Garden", de: "Der Garten bei Nacht" },
  },
  {
    id: "third-panel",
    chapter: 3,
    title: { en: "The scarecrow’s coat", de: "Der Mantel der Vogelscheuche" },
    text: {
      en: "Marta takes the coat off her scarecrow and turns it inside out. There is a garden at night, and in every row, in the finest white, a pair of ears. “So she knew,” says Marta. “All those years I thought I was feeding the crows.” Three panels hang side by side now, and the road leads to the window, and the window looks out on the garden.",
      de: "Marta zieht ihrer Vogelscheuche den Mantel aus und kehrt das Innere nach außen. Da ist ein Garten bei Nacht, und in jeder Reihe, im feinsten Weiß, ein Paar Ohren. „Sie hat es also gewusst“, sagt Marta. „All die Jahre dachte ich, ich füttere die Krähen.“ Drei Bilder hängen jetzt nebeneinander, und der Weg führt zum Fenster, und das Fenster schaut auf den Garten.",
    },
    task: { kind: "read", button: { en: "Hang it up", de: "Aufhängen" } },
  },
  {
    id: "evening",
    chapter: 3,
    title: { en: "Three spaces left", de: "Noch drei leere Plätze" },
    text: {
      en: "There is room for three more panels, and Nana’s list of friends goes on. Next to the fourth name she has written: “Follow the river until you hear bad singing.”",
      de: "Für drei Bilder ist noch Platz, und Omas Freundesliste geht weiter. Neben dem vierten Namen steht: „Folge dem Fluss, bis du jemanden schlecht singen hörst.“",
    },
    task: { kind: "read", button: { en: "Follow the river", de: "Dem Fluss folgen" } },
  },
  {
    id: "grey-painting",
    chapter: 4,
    title: { en: "A very grey painting", de: "Ein sehr graues Gemälde" },
    text: {
      en: "Linnea paints the river every day, singing. This year the merchant with the colours never came. “I can still paint fog,” she says. “I have painted a lot of fog.” You remember the pressed flowers in Nana’s pattern book, one red, one yellow and one blue, and the map on the back.",
      de: "Linnea malt jeden Tag den Fluss und singt dabei. Dieses Jahr ist der Händler mit den Farben nicht gekommen. „Nebel kann ich noch malen“, sagt sie. „Ich habe schon sehr viel Nebel gemalt.“ Dir fallen die gepressten Blumen in Omas Musterbuch ein, eine rot, eine gelb und eine blau, und die Karte auf der Rückseite.",
    },
    task: { kind: "read", button: { en: "Unfold the map", de: "Karte aufklappen" } },
  },
  {
    id: "dye-garden",
    chapter: 4,
    title: { en: "Behind the nettles", de: "Hinter den Brennnesseln" },
    text: {
      en: "Nana had a dye garden. Madder gives red, weld gives yellow and woad gives blue. Nobody has picked anything here for years, and it shows.",
      de: "Oma hatte einen Färbergarten. Krapp gibt Rot, Wau gibt Gelb und Waid gibt Blau. Hier hat seit Jahren niemand mehr etwas geerntet, und das sieht man.",
    },
    task: { kind: "pick", crops: ["madder", "weld", "woad"], count: 3 },
  },
  {
    id: "mixing",
    chapter: 4,
    title: { en: "Three pots on the fire", de: "Drei Töpfe auf dem Feuer" },
    text: {
      en: "Linnea rolls up her sleeves, which does not help the sleeves. She knows exactly what she wants. She just does not know what it is called.",
      de: "Linnea krempelt die Ärmel hoch, was den Ärmeln nicht hilft. Sie weiß genau, was sie will. Sie weiß nur nicht, wie es heißt.",
    },
    task: {
      kind: "mix",
      colors: [
        {
          id: "green",
          wish: {
            en: "“The reeds by the bank, when the wind lies down in them.”",
            de: "„Das Schilf am Ufer, wenn sich der Wind darin schlafen legt.“",
          },
          found: {
            en: "Green. Linnea paints the reeds and forgets to sing.",
            de: "Grün. Linnea malt das Schilf und vergisst zu singen.",
          },
        },
        {
          id: "orange",
          wish: {
            en: "“The water in the evening, when Brandt rows home and pretends not to look.”",
            de: "„Das Wasser am Abend, wenn Brandt nach Hause rudert und so tut, als würde er nicht hinsehen.“",
          },
          found: {
            en: "Orange. “That is it,” says Linnea. “He looks every time.”",
            de: "Orange. „Genau das“, sagt Linnea. „Er sieht jedes Mal hin.“",
          },
        },
        {
          id: "purple",
          wish: {
            en: "“The hills behind it all, just before they go to sleep.”",
            de: "„Die Hügel dahinter, kurz bevor sie einschlafen.“",
          },
          found: {
            en: "Purple. The hills are finished, and so are the sleeves.",
            de: "Lila. Die Hügel sind fertig, und die Ärmel auch.",
          },
        },
      ],
    },
  },
  {
    id: "river-letters",
    chapter: 4,
    title: { en: "Colour gets out", de: "Jetzt wird es bunt" },
    text: {
      en: "Pim carried a painting through the village the right way round, so everybody saw it. Now the valley wants stripes. Nana’s book has a page for that: socks, with a note. “Never the same twice. They will not match anyway.”",
      de: "Pim hat ein Gemälde durchs Dorf getragen, mit der richtigen Seite nach außen, und so haben es alle gesehen. Jetzt will das ganze Tal Streifen. In Omas Musterbuch gibt es dafür eine Seite: Ringelsocken, mit einer Notiz. „Nie zweimal gleich. Zusammenpassen werden sie sowieso nicht.“",
    },
    task: { kind: "help", count: 6 },
  },
  {
    id: "wet-feet",
    chapter: 4,
    title: { en: "Standing in the river", de: "Mitten im Fluss" },
    text: {
      en: "Linnea has found the best view of the valley. It is in the water. She has been there since breakfast and will not come out before the light changes.",
      de: "Linnea hat den schönsten Blick auf das Tal gefunden. Er ist mitten im Wasser. Dort steht sie seit dem Frühstück und kommt nicht heraus, bevor sich das Licht ändert.",
    },
    task: { kind: "deliver", to: "linnea", goods: { socks: 2, blanket: 1 } },
    panel: { en: "The Painted River", de: "Der gemalte Fluss" },
  },
  {
    id: "fourth-panel",
    chapter: 4,
    title: { en: "What was under the paint", de: "Was unter der Farbe war" },
    text: {
      en: "Dry and warm, Linnea scrapes at her old painting board. Under forty layers of river there is wool, and the wool is a river too, in every colour at once. “I ran out of canvas that year,” she says. “I thought it was a very good cloth. I have been painting over the answer.”",
      de: "Trocken und aufgewärmt kratzt Linnea an ihrer alten Maltafel. Unter vierzig Schichten Fluss kommt Wolle zum Vorschein, und auch die Wolle ist ein Fluss, in allen Farben zugleich. „Mir war in dem Jahr die Leinwand ausgegangen“, sagt sie. „Ich fand, das war ein sehr guter Stoff. Ich habe die ganze Zeit die Antwort übermalt.“",
    },
    task: { kind: "read", button: { en: "Hang it up", de: "Aufhängen" } },
  },
  {
    id: "runa-letter",
    chapter: 5,
    title: { en: "Somebody left the gate open", de: "Jemand hat das Tor offen gelassen" },
    from: same("Runa"),
    text: {
      en: "I keep the hut on the pass. I also keep three goats, or did until Tuesday. They have gone down to the valley, because I told them not to. Their wool is the finest there is and their manners are not. I would fetch them, but the first snow is here and somebody must keep the light on.",
      de: "Ich hüte die Hütte auf dem Pass. Ich hüte auch drei Ziegen, jedenfalls bis Dienstag. Sie sind hinunter ins Tal, weil ich es ihnen verboten habe. Ihre Wolle ist die feinste, die es gibt, ihre Manieren sind es nicht. Ich würde sie holen, aber der erste Schnee ist da, und jemand muss dafür sorgen, dass das Licht brennt.",
    },
    task: { kind: "read", button: { en: "Look up at the pass", de: "Zum Pass hinaufschauen" } },
  },
  {
    id: "parcel",
    chapter: 5,
    title: { en: "A parcel for the hut", de: "Ein Paket für die Hütte" },
    text: {
      en: "First things first. If Runa stays up there, she stays up there warm. Pim is going as far as the hut tomorrow and says he does not mind the snow, twice.",
      de: "Eins nach dem anderen. Wenn Runa schon da oben bleibt, dann wenigstens warm. Pim geht morgen bis zur Hütte und sagt, der Schnee mache gar nichts. Zweimal.",
    },
    task: { kind: "deliver", to: "runa", goods: { sweater: 1, beanie: 1, scarf: 1 } },
  },
  {
    id: "goats",
    chapter: 5,
    title: { en: "Not where goats belong", de: "Wo Ziegen nicht hingehören" },
    text: {
      en: "There are bells on your meadow. Three of them, never where you are looking.",
      de: "Auf deiner Wiese läuten Glöckchen. Drei Stück, und nie dort, wo du gerade hinsiehst.",
    },
    task: {
      kind: "search",
      spots: [
        {
          id: "treetop",
          name: { en: "Up in a tree", de: "Oben im Baum" },
          found: {
            en: "A goat, four metres up, eating the view. It is not stuck. It would like you to know that.",
            de: "Eine Ziege, vier Meter hoch, beim Verspeisen der Aussicht. Sie sitzt nicht fest. Das sollst du bitte wissen.",
          },
        },
        {
          id: "washing",
          name: { en: "Behind the washing", de: "Hinter der Wäsche" },
          found: {
            en: "Half a goat. The other half is wearing your pillowcase.",
            de: "Eine halbe Ziege. Die andere Hälfte trägt deinen Kissenbezug.",
          },
        },
        {
          id: "behind-you",
          name: { en: "Where the bell just rang", de: "Wo es gerade geläutet hat" },
          found: {
            en: "A bell in the grass, and no goat. The goat is behind you. It has been for a while.",
            de: "Ein Glöckchen im Gras und keine Ziege. Die Ziege steht hinter dir. Schon eine ganze Weile.",
          },
        },
      ],
    },
  },
  {
    id: "goat-manners",
    chapter: 5,
    title: { en: "An understanding", de: "Eine Übereinkunft" },
    text: {
      en: "Bramble, Professor and Clementine cannot be caught. They can be invited. They will pretend that the treats have nothing to do with it.",
      de: "Distel, Professor und Clementine lassen sich nicht fangen. Einladen lassen sie sich. Sie werden so tun, als hätten die Leckerli nichts damit zu tun.",
    },
    task: { kind: "befriend", animals: ["bramble", "professor", "clementine"] },
    shy: ["bramble", "professor", "clementine"],
  },
  {
    id: "combing",
    chapter: 5,
    title: { en: "The soft part of a goat", de: "Das Weiche an der Ziege" },
    text: {
      en: "Under all that opinion there is cashmere. It is not shorn but combed out, slowly, while the goat leans on you and looks the other way.",
      de: "Unter all dem Eigensinn steckt Kaschmir. Es wird nicht geschoren, sondern ausgekämmt, ganz langsam, während die Ziege sich an dich lehnt und in die andere Richtung schaut.",
    },
    task: { kind: "tend", animal: "goat", count: 3 },
  },
  {
    id: "pass-letters",
    chapter: 5,
    title: { en: "Light as a letter", de: "Leicht wie ein Brief" },
    text: {
      en: "Nana’s book says a good cashmere shawl can be pulled through a ring. Ida’s class has tested it with the school bell. It also works with the school bell.",
      de: "In Omas Musterbuch steht, ein gutes Kaschmirtuch lasse sich durch einen Ring ziehen. Idas Klasse hat es mit der Schulglocke ausprobiert. Mit der Schulglocke geht es auch.",
    },
    task: { kind: "help", count: 6 },
  },
  {
    id: "light-on-the-pass",
    chapter: 5,
    title: { en: "The light on the pass", de: "Das Licht auf dem Pass" },
    text: {
      en: "The snow has reached the windows of the hut. Runa writes that all is well, in very small, very cold letters. Two shawls and a pair of mittens would make it true.",
      de: "Der Schnee reicht bis an die Fenster der Hütte. Runa schreibt, alles sei gut, in sehr kleinen, sehr kalten Buchstaben. Zwei Kaschmirtücher und ein Paar Fäustlinge würden es wahr machen.",
    },
    task: { kind: "deliver", to: "runa", goods: { shawl: 2, mittens: 1 } },
    panel: { en: "The High Pass", de: "Der hohe Pass" },
  },
  {
    id: "fifth-panel",
    chapter: 5,
    title: { en: "Down from the mountain", de: "Vom Berg herunter" },
    text: {
      en: "Runa comes down on skis, wearing both shawls, with a roll of cloth on her back. Mountains, snow, and one small yellow light. “It hung in the window,” she says. “So people could see it from the path. Now they can see it from here.” She scolds the goats for an hour and lets them stay.",
      de: "Runa kommt auf Skiern ins Tal, um die Schultern beide Tücher, auf dem Rücken eine Stoffrolle. Berge, Schnee und ein kleines gelbes Licht. „Es hing im Fenster“, sagt sie. „Damit man es vom Weg aus sieht. Jetzt sieht man es von hier.“ Sie schimpft eine Stunde lang mit den Ziegen und erlaubt ihnen dann zu bleiben.",
    },
    task: { kind: "read", button: { en: "Hang it up", de: "Aufhängen" } },
  },
  {
    id: "no-name",
    chapter: 6,
    title: { en: "The last line on the list", de: "Die letzte Zeile der Liste" },
    text: {
      en: "The sixth friend has no name. There is only a little drawing of a moth, and under it, in Nana’s hand: “I may have told a small lie. The sixth panel is not lost. It is not made yet. You will need all of them for it, and one more thread.”",
      de: "In der sechsten Zeile steht kein Name. Da ist nur eine kleine Zeichnung von einem Falter, und darunter in Omas Handschrift: „Ich habe vielleicht ein bisschen geflunkert. Das sechste Bild ist nicht verloren. Es ist noch gar nicht gemacht. Du wirst sie alle dafür brauchen, und einen Faden mehr.“",
    },
    task: {
      kind: "read",
      button: { en: "Ask Linnea about the moth", de: "Linnea nach dem Falter fragen" },
    },
  },
  {
    id: "cocoons",
    chapter: 6,
    title: { en: "The mulberry tree", de: "Der Maulbeerbaum" },
    text: {
      en: "Linnea has painted it a hundred times: the old mulberry behind the dye garden, with small white moths around it in the evening. When a moth has flown, it leaves its cocoon behind. Take the empty ones. Nobody needs them any more, and they are pure silk.",
      de: "Linnea hat ihn hundertmal gemalt: den alten Maulbeerbaum hinter dem Färbergarten, abends umschwirrt von kleinen weißen Faltern. Wenn ein Falter ausgeflogen ist, bleibt sein Kokon zurück. Nimm die leeren. Die braucht niemand mehr, und sie sind aus reiner Seide.",
    },
    task: { kind: "pick", crops: ["mulberry"], count: 2 },
  },
  {
    id: "silk-letters",
    chapter: 6,
    title: { en: "Ribbons for everything", de: "Bänder für alles" },
    text: {
      en: "The village is up to something. People stop talking when you come round the corner, and everybody suddenly needs a ribbon.",
      de: "Das Dorf führt etwas im Schilde. Gespräche verstummen, wenn du um die Ecke kommst, und plötzlich brauchen alle ein Seidenband.",
    },
    task: { kind: "help", count: 5 },
  },
  {
    id: "needles",
    chapter: 6,
    title: { en: "A chair for everyone", de: "Ein Stuhl für alle" },
    text: {
      en: "So that was it. They have carried every chair in the village into your barn. “We each had a piece of it,” says Ida. “We would like to help with the last one.” Now everybody needs something to practise on, and a ribbon to find their own needle again.",
      de: "Das war es also. Sie haben sämtliche Stühle des Dorfes in deine Scheune getragen. „Wir hatten alle ein Stück davon“, sagt Ida. „Beim letzten möchten wir helfen.“ Jetzt brauchen alle etwas zum Üben und ein Band, um die eigene Nadel wiederzufinden.",
    },
    task: { kind: "deliver", to: "ida", goods: { "granny-square": 3, ribbon: 2 } },
  },
  {
    id: "sixth",
    chapter: 6,
    title: { en: "The sixth panel", de: "Das sechste Bild" },
    text: {
      en: "Wool from Biscuit, hair from Duchess, a cloud from Puff, some of Bramble’s opinion, silk, and all the colours of the river. Otto brings soup. Brandt says he cannot sew and then does the neatest corner of all.",
      de: "Wolle von Keks, Haare von Gräfin, ein Wölkchen von Flocke, etwas von Distels Eigensinn, Seide und alle Farben des Flusses. Otto bringt Suppe. Brandt sagt, er könne nicht nähen, und macht dann die sauberste Ecke von allen.",
    },
    task: { kind: "make", recipe: "sixth-panel" },
    panel: { en: "The Open Door", de: "Die offene Tür" },
  },
  {
    id: "knock",
    chapter: 6,
    title: { en: "Six panels", de: "Sechs Bilder" },
    text: {
      en: "The road leads to the window, the window looks out on the garden, the garden runs down to the river, and the river comes from the pass. In the last panel there is a door. It is open. Nobody says anything for a while. Then something rattles outside. It is only the gate. It sticks.",
      de: "Der Weg führt zum Fenster, das Fenster schaut auf den Garten, der Garten reicht hinunter bis zum Fluss, und der Fluss kommt vom Pass. Auf dem letzten Bild ist eine Tür. Sie steht offen. Eine Weile sagt niemand etwas. Dann rüttelt es draußen. Es ist nur das Tor. Es klemmt.",
    },
    task: { kind: "read", button: { en: "See who it is", de: "Nachsehen, wer da ist" } },
  },
  {
    id: "nana-home",
    chapter: 6,
    title: { en: "Mind the gate", de: "Vorsicht mit dem Tor" },
    text: {
      en: "“I wrote that the farm is yours,” says Nana, and puts down her suitcase. “I never wrote that I was dead, dear. I went to see the sea. It is very large, and nobody there knits.” She looks at the tapestry for a long time. She only finds one mistake, and says it is the best part. Biscuit pretends not to be pleased.",
      de: "„Ich habe geschrieben, dass der Hof dir gehört“, sagt Oma und stellt ihren Koffer ab. „Dass ich tot bin, habe ich nie geschrieben, mein Schatz. Ich war am Meer. Es ist sehr groß, und niemand dort strickt.“ Sie betrachtet lange den Wandteppich. Sie findet nur einen Fehler und sagt, er sei das Beste daran. Keks tut so, als gäbe es keinen Grund zur Freude.",
    },
    task: { kind: "read", button: { en: "Put the kettle on", de: "Teewasser aufsetzen" } },
  },
  {
    id: "home",
    chapter: 6,
    title: { en: "The farm is yours", de: "Der Hof gehört dir" },
    text: {
      en: "Nana has taken the chair by the stove and has opinions about how you hold your needles. The letters keep coming. Come by whenever you like. Somebody will always need a haircut.",
      de: "Oma sitzt jetzt auf dem Stuhl am Ofen und hat eine Meinung dazu, wie du deine Nadeln hältst. Briefe kommen weiterhin. Schau vorbei, wann immer du magst. Irgendwer braucht immer einen Haarschnitt.",
    },
    task: { kind: "end" },
  },
];

export const stepIndex = (id: string) => story.findIndex((step) => step.id === id);
