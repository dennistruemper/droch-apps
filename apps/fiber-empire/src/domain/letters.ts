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
];
