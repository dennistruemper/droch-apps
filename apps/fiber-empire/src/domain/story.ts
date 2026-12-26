import type {
  AnimalKindId,
  Bundle,
  CropId,
  MixtureId,
  PersonId,
  RecipeId,
  TreatId,
} from "./goods.ts";

/** The story as a list of steps. Each one ends when its task is done. */

export type Newcomer = {
  name: string;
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

export type Spot = { id: string; name: string; found: string };

/** A colour somebody asks for in words; the player finds the two dyes. */
export type WantedColor = { id: MixtureId; wish: string; found: string };

export type Task =
  | { kind: "read"; button: string }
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
  title: string;
  text: string;
  /** Who wrote it, when it is a letter. */
  from?: string;
  task: Task;
  /** What happens as the step begins: animals that come home, or shy ones that appear. */
  arrive?: readonly NewcomerId[];
  shy?: readonly NewcomerId[];
  /** A panel of the tapestry comes home when the step ends. */
  panel?: string;
};

export const chapters = [
  { number: 1, title: "The Empty Barn" },
  { number: 2, title: "The Proud Alpacas" },
  { number: 3, title: "The Angora Revolution" },
  { number: 4, title: "The Colour of the River" },
  { number: 5, title: "Up on the Pass" },
  { number: 6, title: "The Last Thread" },
] as const;

/** One panel for every chapter. */
export const tapestrySize = 6;

export const story: readonly Step[] = [
  {
    id: "nana",
    chapter: 1,
    title: "A letter on the kitchen table",
    from: "Nana",
    text: "My dear, if you are reading this, the farm is yours. Mind the gate, it sticks. My tapestry hangs in the barn, or what is left of it. I gave its panels away, one to each friend who needed a piece of home. I think it is time they met again. PS: Biscuit stayed. That sheep will pretend not to be pleased to see you.",
    task: { kind: "read", button: "Open the gate" },
  },
  {
    id: "biscuit",
    chapter: 1,
    title: "One very round sheep",
    text: "Biscuit has not been shorn since spring and can no longer see where the grass is. The shears still hang by the door.",
    task: { kind: "tend", animal: "sheep", count: 1 },
    arrive: ["biscuit"],
  },
  {
    id: "scarf",
    chapter: 1,
    title: "The post must go through",
    text: "Pim leans on the gate, blue around the nose. “Your Nana always promised me a scarf. Said she would get round to it.” There is wool now, and her needles are where she left them.",
    task: { kind: "deliver", to: "pim", goods: { scarf: 1 } },
  },
  {
    id: "neighbours",
    chapter: 1,
    title: "Word gets around",
    text: "Pim wears the scarf on the whole round and tells everyone where it came from. By noon there are letters in the box, and Pebble is back from Pim’s garden. “Ate my roses,” says Pim. “Yours again.”",
    task: { kind: "help", count: 4 },
    arrive: ["pebble"],
  },
  {
    id: "satchel",
    chapter: 1,
    title: "A hole in the satchel",
    text: "Letters keep falling out of Pim’s bag. Three granny squares should patch it nicely.",
    task: { kind: "deliver", to: "pim", goods: { "granny-square": 3 } },
    panel: "The Long Road",
  },
  {
    id: "first-panel",
    chapter: 1,
    title: "The lining",
    text: "The old lining comes out in one piece: a winding road, a gate, and a tiny figure with a bag, all in wool. “She sewed that in the winter my knee went,” says Pim. “So I would always find the way home. I never knew it was part of something.” The first panel is back in the barn.",
    task: { kind: "read", button: "Hang it up" },
  },
  {
    id: "hill",
    chapter: 2,
    title: "Three shapes on the hill",
    from: "Otto",
    text: "Your Nana’s alpacas have been living wild behind my inn. They let nobody near. The tall one spat in my soup, and I must say, from an impressive distance. Perhaps they would come home for somebody with good manners and a full pocket.",
    task: { kind: "read", button: "Fill your pockets" },
  },
  {
    id: "manners",
    chapter: 2,
    title: "Good manners",
    text: "Duchess, Earl and Pepper watch you from the far side of the pasture. Offer them treats. Each has a favourite and will let you know, one way or another, when you get it wrong.",
    task: { kind: "befriend", animals: ["duchess", "earl", "pepper"] },
    shy: ["duchess", "earl", "pepper"],
  },
  {
    id: "alpaca-wool",
    chapter: 2,
    title: "Softer than it looks",
    text: "Duchess has decided that you may cut her hair. She will be watching your work in the water trough.",
    task: { kind: "tend", animal: "alpaca", count: 3 },
  },
  {
    id: "inn-letters",
    chapter: 2,
    title: "The talk of the inn",
    text: "Nana’s pattern book has a chapter on alpaca: sweaters and blankets, with notes in the margin. “Otto runs warm. Brandt never admits he is cold.” The whole inn wants one.",
    task: { kind: "help", count: 6 },
  },
  {
    id: "stove",
    chapter: 2,
    title: "The stove gives up",
    text: "The stove at the inn went out with a cough and will not start again until the smith is back. Otto has a full house tonight.",
    task: { kind: "deliver", to: "otto", goods: { sweater: 1, blanket: 1 } },
    panel: "The Warm Window",
  },
  {
    id: "second-panel",
    chapter: 2,
    title: "The tablecloth",
    text: "With the guests wrapped up, Otto clears the big table and stops. Under forty years of soup there is a window, golden with light, and snow all around it. “She brought it the night we opened,” says Otto. “Nobody had come. So she sat down and ordered everything.” The second panel goes home, after a wash.",
    task: { kind: "read", button: "Hang it up" },
  },
  {
    id: "carrots",
    chapter: 3,
    title: "A mystery among the carrots",
    from: "Marta",
    text: "Something ate my carrots again. Only the best ones. It left this on the fence. Softest thing I ever touched. I am not even angry, I would just like to know. Yours, puzzled, Marta",
    task: { kind: "read", button: "Follow the trail" },
  },
  {
    id: "tracks",
    chapter: 3,
    title: "Very small footprints",
    text: "The trail runs across your own meadow. Look around for what the visitor left behind.",
    task: {
      kind: "search",
      spots: [
        {
          id: "trees",
          name: "Under the trees",
          found: "A tuft of white fluff on the bark, at about the height of your knee.",
        },
        {
          id: "far-side",
          name: "On the far side",
          found: "Half a carrot. The other half was clearly better.",
        },
        {
          id: "yarn-ball",
          name: "Beside the yarn ball",
          found: "Footprints: two long, two short, then nothing for a whole metre. It hops.",
        },
        {
          id: "flowers",
          name: "Among the flowers",
          found: "A small hole, warm inside. Two eyes look back at you and are gone.",
        },
      ],
    },
  },
  {
    id: "soft-bed",
    chapter: 3,
    title: "A soft place to land",
    text: "Marta comes over and looks at the hole for a long time. “It is only cold,” she says. “Make it a bed, and then leave it in peace.”",
    task: { kind: "deliver", to: "marta", goods: { "granny-square": 2, blanket: 1 } },
  },
  {
    id: "night",
    chapter: 3,
    title: "Leave it in peace",
    text: "The bed lies by the hole with a carrot on top. Nothing to do now but go about your day. You may even close the gate and come back later.",
    task: { kind: "wait", seconds: 120 },
  },
  {
    id: "puff",
    chapter: 3,
    title: "A cloud with ears",
    text: "The carrot is gone. In the middle of the bed sits a ball of the finest wool you have ever seen, and it is breathing. It is an angora bunny. Nobody has seen one in the valley since your Nana was young. No shears for this one: take the brush, and take your time.",
    task: { kind: "tend", animal: "angora", count: 1 },
    arrive: ["puff"],
  },
  {
    id: "burrow",
    chapter: 3,
    title: "Two more pairs of eyes",
    text: "Puff was not alone. Nettle and Thimble have come out to see what the brushing is about. They are shy, and they have opinions about treats.",
    task: { kind: "befriend", animals: ["nettle", "thimble"] },
    shy: ["nettle", "thimble"],
  },
  {
    id: "mitten-letters",
    chapter: 3,
    title: "Everybody wants mittens",
    text: "Marta tried on the first pair of angora mittens and refused to take them off to shake hands. Now everyone has read about it, because Pim cannot keep a secret on a round of nineteen houses.",
    task: { kind: "help", count: 8 },
  },
  {
    id: "marta-gift",
    chapter: 3,
    title: "Cold hands, early mornings",
    text: "Marta is up before the sun to plant next year’s carrots. She has added a row. “For the visitors,” she says, and looks elsewhere.",
    task: { kind: "deliver", to: "marta", goods: { mittens: 2, scarf: 1 } },
    panel: "The Night Garden",
  },
  {
    id: "third-panel",
    chapter: 3,
    title: "The scarecrow’s coat",
    text: "Marta takes the coat off her scarecrow and turns it inside out. There is a garden at night, and in every row, in the finest white, a pair of ears. “So she knew,” says Marta. “All those years I thought I was feeding the crows.” Three panels hang side by side now, and the road leads to the window, and the window looks out on the garden.",
    task: { kind: "read", button: "Hang it up" },
  },
  {
    id: "evening",
    chapter: 3,
    title: "Three spaces left",
    text: "There is room for three more panels, and Nana’s list of friends goes on. Next to the fourth name she has written: “Follow the river until you hear bad singing.”",
    task: { kind: "read", button: "Follow the river" },
  },
  {
    id: "grey-painting",
    chapter: 4,
    title: "A very grey painting",
    text: "Linnea paints the river every day, singing. This year the merchant with the colours never came. “I can still paint fog,” she says. “I have painted a lot of fog.” You remember the pressed flowers in Nana’s pattern book, one red, one yellow and one blue, and the map on the back.",
    task: { kind: "read", button: "Unfold the map" },
  },
  {
    id: "dye-garden",
    chapter: 4,
    title: "Behind the nettles",
    text: "Nana had a dye garden. Madder gives red, weld gives yellow and woad gives blue. Nobody has picked anything here for years, and it shows.",
    task: { kind: "pick", crops: ["madder", "weld", "woad"], count: 3 },
  },
  {
    id: "mixing",
    chapter: 4,
    title: "Three pots on the fire",
    text: "Linnea rolls up her sleeves, which does not help the sleeves. She knows exactly what she wants. She just does not know what it is called.",
    task: {
      kind: "mix",
      colors: [
        {
          id: "green",
          wish: "“The reeds by the bank, when the wind lies down in them.”",
          found: "Green. Linnea paints the reeds and forgets to sing.",
        },
        {
          id: "orange",
          wish: "“The water in the evening, when Brandt rows home and pretends not to look.”",
          found: "Orange. “That is it,” says Linnea. “He looks every time.”",
        },
        {
          id: "purple",
          wish: "“The hills behind it all, just before they go to sleep.”",
          found: "Purple. The hills are finished, and so are the sleeves.",
        },
      ],
    },
  },
  {
    id: "river-letters",
    chapter: 4,
    title: "Colour gets out",
    text: "Pim carried a painting through the village the right way round, so everybody saw it. Now the valley wants stripes. Nana’s book has a page for that: socks, with a note. “Never the same twice. They will not match anyway.”",
    task: { kind: "help", count: 6 },
  },
  {
    id: "wet-feet",
    chapter: 4,
    title: "Standing in the river",
    text: "Linnea has found the best view of the valley. It is in the water. She has been there since breakfast and will not come out before the light changes.",
    task: { kind: "deliver", to: "linnea", goods: { socks: 2, blanket: 1 } },
    panel: "The Painted River",
  },
  {
    id: "fourth-panel",
    chapter: 4,
    title: "What was under the paint",
    text: "Dry and warm, Linnea scrapes at her old painting board. Under forty layers of river there is wool, and the wool is a river too, in every colour at once. “I ran out of canvas that year,” she says. “I thought it was a very good cloth. I have been painting over the answer.”",
    task: { kind: "read", button: "Hang it up" },
  },
  {
    id: "runa-letter",
    chapter: 5,
    title: "Somebody left the gate open",
    from: "Runa",
    text: "I keep the hut on the pass. I also keep three goats, or did until Tuesday. They have gone down to the valley, because I told them not to. Their wool is the finest there is and their manners are not. I would fetch them, but the first snow is here and somebody must keep the light on.",
    task: { kind: "read", button: "Look up at the pass" },
  },
  {
    id: "parcel",
    chapter: 5,
    title: "A parcel for the hut",
    text: "First things first. If Runa stays up there, she stays up there warm. Pim is going as far as the hut tomorrow and says he does not mind the snow, twice.",
    task: { kind: "deliver", to: "runa", goods: { sweater: 1, beanie: 1, scarf: 1 } },
  },
  {
    id: "goats",
    chapter: 5,
    title: "Not where goats belong",
    text: "There are bells on your meadow. Three of them, never where you are looking.",
    task: {
      kind: "search",
      spots: [
        {
          id: "treetop",
          name: "Up in a tree",
          found:
            "A goat, four metres up, eating the view. It is not stuck. It would like you to know that.",
        },
        {
          id: "washing",
          name: "Behind the washing",
          found: "Half a goat. The other half is wearing your pillowcase.",
        },
        {
          id: "behind-you",
          name: "Where the bell just rang",
          found:
            "A bell in the grass, and no goat. The goat is behind you. It has been for a while.",
        },
      ],
    },
  },
  {
    id: "goat-manners",
    chapter: 5,
    title: "An understanding",
    text: "Bramble, Professor and Clementine cannot be caught. They can be invited. They will pretend that the treats have nothing to do with it.",
    task: { kind: "befriend", animals: ["bramble", "professor", "clementine"] },
    shy: ["bramble", "professor", "clementine"],
  },
  {
    id: "combing",
    chapter: 5,
    title: "The soft part of a goat",
    text: "Under all that opinion there is cashmere. It is not shorn but combed out, slowly, while the goat leans on you and looks the other way.",
    task: { kind: "tend", animal: "goat", count: 3 },
  },
  {
    id: "pass-letters",
    chapter: 5,
    title: "Light as a letter",
    text: "Nana’s book says a good cashmere shawl can be pulled through a ring. Ida’s class has tested it with the school bell. It also works with the school bell.",
    task: { kind: "help", count: 6 },
  },
  {
    id: "light-on-the-pass",
    chapter: 5,
    title: "The light on the pass",
    text: "The snow has reached the windows of the hut. Runa writes that all is well, in very small, very cold letters. Two shawls and a pair of mittens would make it true.",
    task: { kind: "deliver", to: "runa", goods: { shawl: 2, mittens: 1 } },
    panel: "The High Pass",
  },
  {
    id: "fifth-panel",
    chapter: 5,
    title: "Down from the mountain",
    text: "Runa comes down on skis, wearing both shawls, with a roll of cloth on her back. Mountains, snow, and one small yellow light. “It hung in the window,” she says. “So people could see it from the path. Now they can see it from here.” She scolds the goats for an hour and lets them stay.",
    task: { kind: "read", button: "Hang it up" },
  },
  {
    id: "no-name",
    chapter: 6,
    title: "The last line on the list",
    text: "The sixth friend has no name. There is only a little drawing of a moth, and under it, in Nana’s hand: “I may have told a small lie. The sixth panel is not lost. It is not made yet. You will need all of them for it, and one more thread.”",
    task: { kind: "read", button: "Ask Linnea about the moth" },
  },
  {
    id: "cocoons",
    chapter: 6,
    title: "The mulberry tree",
    text: "Linnea has painted it a hundred times: the old mulberry behind the dye garden, with small white moths around it in the evening. When a moth has flown, it leaves its cocoon behind. Take the empty ones. Nobody needs them any more, and they are pure silk.",
    task: { kind: "pick", crops: ["mulberry"], count: 2 },
  },
  {
    id: "silk-letters",
    chapter: 6,
    title: "Ribbons for everything",
    text: "The village is up to something. People stop talking when you come round the corner, and everybody suddenly needs a ribbon.",
    task: { kind: "help", count: 5 },
  },
  {
    id: "needles",
    chapter: 6,
    title: "A chair for everyone",
    text: "So that was it. They have carried every chair in the village into your barn. “We each had a piece of it,” says Ida. “We would like to help with the last one.” Now everybody needs something to practise on, and a ribbon to find their own needle again.",
    task: { kind: "deliver", to: "ida", goods: { "granny-square": 3, ribbon: 2 } },
  },
  {
    id: "sixth",
    chapter: 6,
    title: "The sixth panel",
    text: "Wool from Biscuit, hair from Duchess, a cloud from Puff, some of Bramble’s opinion, silk, and all the colours of the river. Otto brings soup. Brandt says he cannot sew and then does the neatest corner of all.",
    task: { kind: "make", recipe: "sixth-panel" },
    panel: "The Open Door",
  },
  {
    id: "knock",
    chapter: 6,
    title: "Six panels",
    text: "The road leads to the window, the window looks out on the garden, the garden runs down to the river, and the river comes from the pass. In the last panel there is a door. It is open. Nobody says anything for a while. Then something rattles outside. It is only the gate. It sticks.",
    task: { kind: "read", button: "See who it is" },
  },
  {
    id: "nana-home",
    chapter: 6,
    title: "Mind the gate",
    text: "“I wrote that the farm is yours,” says Nana, and puts down her suitcase. “I never wrote that I was dead, dear. I went to see the sea. It is very large, and nobody there knits.” She looks at the tapestry for a long time. She only finds one mistake, and says it is the best part. Biscuit pretends not to be pleased.",
    task: { kind: "read", button: "Put the kettle on" },
  },
  {
    id: "home",
    chapter: 6,
    title: "The farm is yours",
    text: "Nana has taken the chair by the stove and has opinions about how you hold your needles. The letters keep coming. Come by whenever you like. Somebody will always need a haircut.",
    task: { kind: "end" },
  },
];

export const stepIndex = (id: string) => story.findIndex((step) => step.id === id);
