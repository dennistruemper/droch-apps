import type { Bundle, PersonId } from "./goods.ts";
import type { Localized } from "./language.ts";

export type LetterTemplate = {
  id: string;
  from: PersonId;
  text: Localized;
  thanks: Localized;
  goods: Bundle;
};

/** Requests from the valley. Which ones arrive depends on what the player can make. */
export const letterTemplates: readonly LetterTemplate[] = [
  {
    id: "ida-pegs",
    from: "ida",
    text: {
      en: "Our coat pegs all look the same and every day ends in tears. A coloured square above each would settle it.",
      de: "Unsere Garderobenhaken sehen alle gleich aus, und jeder Tag endet mit Tränen. Über jedem ein buntes Quadrat, und die Sache wäre geklärt.",
    },
    thanks: {
      en: "Every child has a square now. Two have already swapped.",
      de: "Jedes Kind hat jetzt sein Quadrat. Zwei haben schon getauscht.",
    },
    goods: { "granny-square": 2 },
  },
  {
    id: "twins-kite",
    from: "twins",
    text: {
      en: "Our kite needs a tail. A really long one. Do not tell Ida why we need it.",
      de: "Unser Drachen braucht einen Schwanz. Einen richtig langen. Sag Ida nicht, wofür.",
    },
    thanks: {
      en: "It flew over the school! Ida waved. We think it was waving.",
      de: "Er ist über die Schule geflogen! Ida hat gewinkt. Wir glauben, das war Winken.",
    },
    goods: { scarf: 1 },
  },
  {
    id: "brandt-bell",
    from: "brandt",
    text: {
      en: "The ferry bell wakes the ducks. I am not sentimental. It just wants wrapping up a bit.",
      de: "Die Glocke der Fähre weckt die Enten. Ich bin nicht sentimental. Man müsste sie nur ein bisschen einwickeln.",
    },
    thanks: {
      en: "The ducks slept till eight. Not that I checked.",
      de: "Die Enten haben bis acht geschlafen. Nicht, dass ich nachgesehen hätte.",
    },
    goods: { "granny-square": 1 },
  },
  {
    id: "otto-kettle",
    from: "otto",
    text: {
      en: "I have burned my hand on the big kettle for the last time. This month.",
      de: "Ich habe mir zum letzten Mal die Hand am großen Kessel verbrannt. Diesen Monat.",
    },
    thanks: {
      en: "The kettle looks splendid. My hand sends its regards.",
      de: "Der Kessel sieht prächtig aus. Meine Hand lässt grüßen.",
    },
    goods: { "granny-square": 3 },
  },
  {
    id: "ida-snowman",
    from: "ida",
    text: {
      en: "The class built a snowman and now they worry about him at night.",
      de: "Die Klasse hat einen Schneemann gebaut und macht sich jetzt nachts Sorgen um ihn.",
    },
    thanks: {
      en: "He has a scarf and a name. The name is Gerald.",
      de: "Er hat einen Schal und einen Namen. Er heißt Gerald.",
    },
    goods: { scarf: 1, "granny-square": 1 },
  },
  {
    id: "marta-scarecrow",
    from: "marta",
    text: {
      en: "The crows sit on my scarecrow. I think he lacks authority. Could he have a hat?",
      de: "Die Krähen sitzen auf meiner Vogelscheuche. Ich glaube, ihr fehlt es an Autorität. Könnte sie eine Mütze bekommen?",
    },
    thanks: {
      en: "The crows now sit next to him. It is a start.",
      de: "Die Krähen sitzen jetzt neben ihr. Es ist ein Anfang.",
    },
    goods: { beanie: 1 },
  },
  {
    id: "twins-heads",
    from: "twins",
    text: {
      en: "We need two hats that look exactly the same. It is for science.",
      de: "Wir brauchen zwei Mützen, die genau gleich aussehen. Es ist für die Wissenschaft.",
    },
    thanks: {
      en: "Nobody could tell us apart all day! Even we got muddled.",
      de: "Den ganzen Tag konnte uns niemand auseinanderhalten! Wir selbst auch nicht immer.",
    },
    goods: { beanie: 2 },
  },
  {
    id: "pim-dogs",
    from: "pim",
    text: {
      en: "The dog at number nine takes my hat every morning. I would like to bring one of its own.",
      de: "Der Hund von Nummer neun nimmt mir jeden Morgen die Mütze weg. Ich möchte ihm eine eigene mitbringen.",
    },
    thanks: {
      en: "It carries the hat to the gate and waits for me. We are friends now.",
      de: "Er trägt die Mütze zum Tor und wartet auf mich. Wir sind jetzt Freunde.",
    },
    goods: { beanie: 1, "granny-square": 1 },
  },
  {
    id: "brandt-draught",
    from: "brandt",
    text: {
      en: "There is a draught in the ferry house. The cat complains. The cat, mind you.",
      de: "Im Fährhaus zieht es. Die Katze beschwert sich. Die Katze, wohlgemerkt.",
    },
    thanks: {
      en: "The cat is satisfied. I may have borrowed it once.",
      de: "Die Katze ist zufrieden. Kann sein, dass ich mir die Decke einmal geliehen habe.",
    },
    goods: { blanket: 1 },
  },
  {
    id: "otto-guest",
    from: "otto",
    text: {
      en: "A guest left for the pass in a summer shirt. If we hurry, Pim can still catch up.",
      de: "Ein Gast ist im Sommerhemd zum Pass aufgebrochen. Wenn wir uns beeilen, holt Pim ihn noch ein.",
    },
    thanks: {
      en: "Pim caught up at the second bend. The guest sent back a postcard for you.",
      de: "Pim hat ihn an der zweiten Kurve eingeholt. Der Gast hat dir eine Postkarte geschickt.",
    },
    goods: { sweater: 1 },
  },
  {
    id: "ida-play",
    from: "ida",
    text: {
      en: "We are putting on a play about a king. The king must not freeze during his long speech.",
      de: "Wir führen ein Stück über einen König auf. Der König darf bei seiner langen Rede nicht frieren.",
    },
    thanks: {
      en: "The king wore the sweater and forgot the speech. Best play in years.",
      de: "Der König trug den Pullover und vergaß die Rede. Das beste Stück seit Jahren.",
    },
    goods: { sweater: 1, scarf: 1 },
  },
  {
    id: "marta-picnic",
    from: "marta",
    text: {
      en: "I promised myself a picnic this year. The ground, however, is the ground.",
      de: "Ich habe mir für dieses Jahr ein Picknick versprochen. Der Boden ist allerdings der Boden.",
    },
    thanks: {
      en: "I sat for an hour and did nothing at all. I can recommend it.",
      de: "Ich habe eine Stunde dagesessen und überhaupt nichts getan. Kann ich empfehlen.",
    },
    goods: { blanket: 1, "granny-square": 2 },
  },
  {
    id: "brandt-rowing",
    from: "brandt",
    text: {
      en: "Fingers go stiff on the oars. The mittens the others have are very soft, I hear. Not that I asked.",
      de: "An den Rudern werden die Finger steif. Die Fäustlinge der anderen sollen sehr weich sein. Nicht, dass ich gefragt hätte.",
    },
    thanks: {
      en: "Warm. Thank you. Do not tell the others I wrote that.",
      de: "Warm. Danke. Sag den anderen nicht, dass ich das geschrieben habe.",
    },
    goods: { mittens: 1 },
  },
  {
    id: "twins-snowball",
    from: "twins",
    text: {
      en: "We made a snowball bigger than Lu. Now our hands are cold and it is rolling. Please be quick.",
      de: "Wir haben einen Schneeball gemacht, der größer ist als Lu. Jetzt sind unsere Hände kalt, und er rollt. Bitte beeil dich.",
    },
    thanks: {
      en: "It stopped at the inn. Otto is keeping it.",
      de: "Er ist am Gasthaus stehen geblieben. Otto behält ihn.",
    },
    goods: { mittens: 2 },
  },
  {
    id: "ida-choir",
    from: "ida",
    text: {
      en: "The choir sings outdoors this winter. The high notes are fine, the fingers are not.",
      de: "Der Chor singt diesen Winter im Freien. Die hohen Töne sitzen, die Finger nicht.",
    },
    thanks: {
      en: "They sang the whole second verse for you. It has a sheep in it.",
      de: "Sie haben die ganze zweite Strophe für dich gesungen. Es kommt ein Schaf darin vor.",
    },
    goods: { mittens: 1, scarf: 1 },
  },
  {
    id: "pim-window",
    from: "pim",
    text: {
      en: "There is a house at the end of my round where nobody ever gets a letter. I would like to bring something.",
      de: "Am Ende meiner Runde steht ein Haus, in dem nie jemand Post bekommt. Ich möchte etwas mitbringen.",
    },
    thanks: {
      en: "She opened the door this time. We had tea. She writes letters now.",
      de: "Diesmal hat sie die Tür aufgemacht. Wir haben Tee getrunken. Sie schreibt jetzt Briefe.",
    },
    goods: { mittens: 1, blanket: 1 },
  },
  {
    id: "linnea-ferry",
    from: "linnea",
    text: {
      en: "Brandt says his ferry looks fine as it is. It is brown. Could his feet at least be a surprise?",
      de: "Brandt sagt, seine Fähre sei schön, wie sie ist. Sie ist braun. Dürfen wenigstens seine Füße eine Überraschung sein?",
    },
    thanks: {
      en: "He has not said a word about them. He has rolled up his trousers.",
      de: "Er hat kein Wort darüber verloren. Er hat die Hosenbeine hochgekrempelt.",
    },
    goods: { socks: 1 },
  },
  {
    id: "twins-odd",
    from: "twins",
    text: {
      en: "If we each wear one of yours and one of the other’s, nobody has a pair and everybody has two. We need two pairs to check.",
      de: "Wenn wir beide je eine von uns und eine vom anderen tragen, hat niemand ein Paar und alle haben zwei. Zum Nachprüfen brauchen wir zwei Paar.",
    },
    thanks: {
      en: "It works! Ida has asked us to stop explaining it.",
      de: "Es stimmt! Ida hat uns gebeten, es nicht mehr zu erklären.",
    },
    goods: { socks: 2 },
  },
  {
    id: "otto-lost",
    from: "otto",
    text: {
      en: "I have a box of single socks that guests left behind. It makes me sad. I would like to put one whole pair on top.",
      de: "Ich habe eine Kiste mit einzelnen Socken, die Gäste vergessen haben. Sie macht mich traurig. Ich möchte ein ganzes Paar obenauf legen.",
    },
    thanks: {
      en: "The box looks hopeful now. Somebody came back for theirs.",
      de: "Die Kiste sieht jetzt hoffnungsvoll aus. Jemand ist zurückgekommen und hat seine Socke geholt.",
    },
    goods: { socks: 1, "granny-square": 2 },
  },
  {
    id: "ida-stage",
    from: "ida",
    text: {
      en: "For the summer play somebody has to be a rainbow. It is a short part, but an important one.",
      de: "Im Sommerstück muss jemand einen Regenbogen spielen. Es ist eine kleine Rolle, aber eine wichtige.",
    },
    thanks: {
      en: "The rainbow was a success. It bowed four times.",
      de: "Der Regenbogen war ein Erfolg. Er hat sich viermal verbeugt.",
    },
    goods: { socks: 1, scarf: 1 },
  },
  {
    id: "runa-guests",
    from: "runa",
    text: {
      en: "Two walkers came over the pass in the dark. They are sitting at my stove, looking at my shawl. Politely.",
      de: "Zwei Wanderer sind im Dunkeln über den Pass gekommen. Sie sitzen an meinem Ofen und schauen auf mein Tuch. Höflich.",
    },
    thanks: {
      en: "They left this morning and waved with it until the second bend.",
      de: "Heute Morgen sind sie los und haben damit gewinkt, bis zur zweiten Kurve.",
    },
    goods: { shawl: 1 },
  },
  {
    id: "marta-market",
    from: "marta",
    text: {
      en: "I am told one dresses up for the big market. I have a clean apron. Is there anything between that and a crown?",
      de: "Für den großen Markt soll man sich ja schick machen. Ich habe eine saubere Schürze. Gibt es etwas zwischen Schürze und Krone?",
    },
    thanks: {
      en: "Three people asked me where the shawl is from. Nobody asked about the carrots. I did not mind.",
      de: "Drei Leute haben gefragt, woher das Tuch ist. Nach den Karotten hat niemand gefragt. Es hat mir nichts ausgemacht.",
    },
    goods: { shawl: 1 },
  },
  {
    id: "brandt-moon",
    from: "brandt",
    text: {
      en: "I row out some evenings to see the moon in the water. For the job. It gets cold out there, on the job.",
      de: "An manchen Abenden rudere ich hinaus und sehe mir den Mond im Wasser an. Beruflich. Es wird kalt da draußen, beruflich.",
    },
    thanks: {
      en: "The moon was in order. I will check again tomorrow.",
      de: "Der Mond war in Ordnung. Ich sehe morgen noch einmal nach.",
    },
    goods: { shawl: 1, socks: 1 },
  },
  {
    id: "pim-parcel",
    from: "pim",
    text: {
      en: "I have a parcel with no string, and I have promised it would arrive looking like a present.",
      de: "Ich habe ein Paket ohne Schnur und habe versprochen, dass es wie ein Geschenk aussieht, wenn es ankommt.",
    },
    thanks: {
      en: "She kept the ribbon and made me guess what was in the parcel. It was jam.",
      de: "Sie hat das Band behalten, und ich musste raten, was im Paket war. Es war Marmelade.",
    },
    goods: { ribbon: 1 },
  },
  {
    id: "twins-kite-two",
    from: "twins",
    text: {
      en: "The kite is back. It needs a new tail, a shiny one. Ida knows this time. She wants a turn.",
      de: "Der Drachen ist wieder da. Er braucht einen neuen Schwanz, einen glänzenden. Ida weiß diesmal Bescheid. Sie will auch mal.",
    },
    thanks: {
      en: "Ida had eleven turns. We counted.",
      de: "Ida war elfmal dran. Wir haben mitgezählt.",
    },
    goods: { ribbon: 2 },
  },
  {
    id: "linnea-frame",
    from: "linnea",
    text: {
      en: "I have sold a painting! I would like to tie it up nicely, and then not sell it after all, I think.",
      de: "Ich habe ein Gemälde verkauft! Ich möchte es schön einpacken und dann, glaube ich, doch nicht verkaufen.",
    },
    thanks: {
      en: "It hangs in my kitchen with a ribbon on. Best sale I ever made.",
      de: "Es hängt mit Band in meiner Küche. Mein bester Verkauf bisher.",
    },
    goods: { ribbon: 1, "granny-square": 1 },
  },
  {
    id: "runa-goat",
    from: "runa",
    text: {
      en: "Tell Professor he left his bell up here. I have polished it. He will want it on something decent.",
      de: "Sag Professor, dass er sein Glöckchen hier oben vergessen hat. Ich habe es poliert. Er wird es an etwas Anständigem tragen wollen.",
    },
    thanks: {
      en: "I can hear him from the pass again. I had missed it, but do not tell him.",
      de: "Ich höre ihn wieder bis zum Pass. Es hat mir gefehlt, aber sag ihm das nicht.",
    },
    goods: { ribbon: 1, beanie: 1 },
  },
];
