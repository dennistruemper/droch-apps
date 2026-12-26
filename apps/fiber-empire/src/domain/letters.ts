import type { Bundle, PersonId } from "./goods.ts";

export type LetterTemplate = {
  id: string;
  from: PersonId;
  text: string;
  thanks: string;
  goods: Bundle;
};

/** Requests from the valley. Which ones arrive depends on what the player can make. */
export const letterTemplates: readonly LetterTemplate[] = [
  {
    id: "ida-pegs",
    from: "ida",
    text: "Our coat pegs all look the same and every day ends in tears. A coloured square above each would settle it.",
    thanks: "Every child has a square now. Two have already swapped.",
    goods: { "granny-square": 2 },
  },
  {
    id: "twins-kite",
    from: "twins",
    text: "Our kite needs a tail. A really long one. Do not tell Ida why we need it.",
    thanks: "It flew over the school! Ida waved. We think it was waving.",
    goods: { scarf: 1 },
  },
  {
    id: "brandt-bell",
    from: "brandt",
    text: "The ferry bell wakes the ducks. I am not sentimental. It just wants wrapping up a bit.",
    thanks: "The ducks slept till eight. Not that I checked.",
    goods: { "granny-square": 1 },
  },
  {
    id: "otto-kettle",
    from: "otto",
    text: "I have burned my hand on the big kettle for the last time. This month.",
    thanks: "The kettle looks splendid. My hand sends its regards.",
    goods: { "granny-square": 3 },
  },
  {
    id: "ida-snowman",
    from: "ida",
    text: "The class built a snowman and now they worry about him at night.",
    thanks: "He has a scarf and a name. The name is Gerald.",
    goods: { scarf: 1, "granny-square": 1 },
  },
  {
    id: "marta-scarecrow",
    from: "marta",
    text: "The crows sit on my scarecrow. I think he lacks authority. Could he have a hat?",
    thanks: "The crows now sit next to him. It is a start.",
    goods: { beanie: 1 },
  },
  {
    id: "twins-heads",
    from: "twins",
    text: "We need two hats that look exactly the same. It is for science.",
    thanks: "Nobody could tell us apart all day! Even we got muddled.",
    goods: { beanie: 2 },
  },
  {
    id: "pim-dogs",
    from: "pim",
    text: "The dog at number nine takes my hat every morning. I would like to bring one of its own.",
    thanks: "It carries the hat to the gate and waits for me. We are friends now.",
    goods: { beanie: 1, "granny-square": 1 },
  },
  {
    id: "brandt-draught",
    from: "brandt",
    text: "There is a draught in the ferry house. The cat complains. The cat, mind you.",
    thanks: "The cat is satisfied. I may have borrowed it once.",
    goods: { blanket: 1 },
  },
  {
    id: "otto-guest",
    from: "otto",
    text: "A guest left for the pass in a summer shirt. If we hurry, Pim can still catch up.",
    thanks: "Pim caught up at the second bend. The guest sent back a postcard for you.",
    goods: { sweater: 1 },
  },
  {
    id: "ida-play",
    from: "ida",
    text: "We are putting on a play about a king. The king must not freeze during his long speech.",
    thanks: "The king wore the sweater and forgot the speech. Best play in years.",
    goods: { sweater: 1, scarf: 1 },
  },
  {
    id: "marta-picnic",
    from: "marta",
    text: "I promised myself a picnic this year. The ground, however, is the ground.",
    thanks: "I sat for an hour and did nothing at all. I can recommend it.",
    goods: { blanket: 1, "granny-square": 2 },
  },
  {
    id: "brandt-rowing",
    from: "brandt",
    text: "Fingers go stiff on the oars. The mittens the others have are very soft, I hear. Not that I asked.",
    thanks: "Warm. Thank you. Do not tell the others I wrote that.",
    goods: { mittens: 1 },
  },
  {
    id: "twins-snowball",
    from: "twins",
    text: "We made a snowball bigger than Lu. Now our hands are cold and it is rolling. Please be quick.",
    thanks: "It stopped at the inn. Otto is keeping it.",
    goods: { mittens: 2 },
  },
  {
    id: "ida-choir",
    from: "ida",
    text: "The choir sings outdoors this winter. The high notes are fine, the fingers are not.",
    thanks: "They sang the whole second verse for you. It has a sheep in it.",
    goods: { mittens: 1, scarf: 1 },
  },
  {
    id: "pim-window",
    from: "pim",
    text: "There is a house at the end of my round where nobody ever gets a letter. I would like to bring something.",
    thanks: "She opened the door this time. We had tea. She writes letters now.",
    goods: { mittens: 1, blanket: 1 },
  },
  {
    id: "linnea-ferry",
    from: "linnea",
    text: "Brandt says his ferry looks fine as it is. It is brown. Could his feet at least be a surprise?",
    thanks: "He has not said a word about them. He has rolled up his trousers.",
    goods: { socks: 1 },
  },
  {
    id: "twins-odd",
    from: "twins",
    text: "If we each wear one of yours and one of the other’s, nobody has a pair and everybody has two. We need two pairs to check.",
    thanks: "It works! Ida has asked us to stop explaining it.",
    goods: { socks: 2 },
  },
  {
    id: "otto-lost",
    from: "otto",
    text: "I have a box of single socks that guests left behind. It makes me sad. I would like to put one whole pair on top.",
    thanks: "The box looks hopeful now. Somebody came back for theirs.",
    goods: { socks: 1, "granny-square": 2 },
  },
  {
    id: "ida-stage",
    from: "ida",
    text: "For the summer play somebody has to be a rainbow. It is a short part, but an important one.",
    thanks: "The rainbow was a success. It bowed four times.",
    goods: { socks: 1, scarf: 1 },
  },
  {
    id: "runa-guests",
    from: "runa",
    text: "Two walkers came over the pass in the dark. They are sitting at my stove, looking at my shawl. Politely.",
    thanks: "They left this morning and waved with it until the second bend.",
    goods: { shawl: 1 },
  },
  {
    id: "marta-market",
    from: "marta",
    text: "I am told one dresses up for the big market. I have a clean apron. Is there anything between that and a crown?",
    thanks:
      "Three people asked me where the shawl is from. Nobody asked about the carrots. I did not mind.",
    goods: { shawl: 1 },
  },
  {
    id: "brandt-moon",
    from: "brandt",
    text: "I row out some evenings to see the moon in the water. For the job. It gets cold out there, on the job.",
    thanks: "The moon was in order. I will check again tomorrow.",
    goods: { shawl: 1, socks: 1 },
  },
  {
    id: "pim-parcel",
    from: "pim",
    text: "I have a parcel with no string, and I have promised it would arrive looking like a present.",
    thanks: "She kept the ribbon and made me guess what was in the parcel. It was jam.",
    goods: { ribbon: 1 },
  },
  {
    id: "twins-kite-two",
    from: "twins",
    text: "The kite is back. It needs a new tail, a shiny one. Ida knows this time. She wants a turn.",
    thanks: "Ida had eleven turns. We counted.",
    goods: { ribbon: 2 },
  },
  {
    id: "linnea-frame",
    from: "linnea",
    text: "I have sold a painting! I would like to tie it up nicely, and then not sell it after all, I think.",
    thanks: "It hangs in my kitchen with a ribbon on. Best sale I ever made.",
    goods: { ribbon: 1, "granny-square": 1 },
  },
  {
    id: "runa-goat",
    from: "runa",
    text: "Tell Professor he left his bell up here. I have polished it. He will want it on something decent.",
    thanks: "I can hear him from the pass again. I had missed it, but do not tell him.",
    goods: { ribbon: 1, beanie: 1 },
  },
];
