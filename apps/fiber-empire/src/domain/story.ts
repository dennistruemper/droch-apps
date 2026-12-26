import type { AnimalKindId, Bundle, PersonId, TreatId } from "./goods.ts";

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
} as const satisfies Record<string, Newcomer>;

export type NewcomerId = keyof typeof newcomers;

export type Spot = { id: string; name: string; found: string };

export type Task =
  | { kind: "read"; button: string }
  | { kind: "tend"; animal: AnimalKindId; count: number }
  | { kind: "deliver"; to: PersonId; goods: Bundle }
  | { kind: "help"; count: number }
  | { kind: "befriend"; animals: readonly NewcomerId[] }
  | { kind: "search"; spots: readonly Spot[] }
  | { kind: "wait"; seconds: number }
  | { kind: "end" };

export type Step = {
  id: string;
  chapter: 1 | 2 | 3;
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
] as const;

/** Nana’s tapestry has six panels; the later ones belong to chapters still to come. */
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
    text: "There is room for three more panels, and Nana’s list of friends goes on: a painter by the river, somebody up on the pass. That is a story for another day. Until then the letters keep coming, and Biscuit needs a haircut.",
    task: { kind: "end" },
  },
];

export const stepIndex = (id: string) => story.findIndex((step) => step.id === id);
