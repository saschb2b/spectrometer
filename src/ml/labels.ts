import type { SourceCategory } from "@/state/types";

/**
 * Turning AudioSet labels (527 classes) into useful source names and Lab categories.
 * Room/ambience labels describe the recording, not the source, so they never become names.
 */
const NOT_A_SOURCE = new Set([
  "Silence",
  "Inside, small room",
  "Inside, large room or hall",
  "Inside, public space",
  "Outside, urban or manmade",
  "Outside, rural or natural",
  "Environmental noise",
  "Noise",
  "Static",
  "White noise",
  "Pink noise",
  "Sound effect",
  "Reverberation",
  "Echo",
  "Distortion",
  "Sidetone",
  "Cacophony",
]);

/**
 * Umbrella classes of the AudioSet ontology. They often score highest because every child adds to
 * them; for a name, a specific child that is nearly as likely says more ("Whispering", not "Speech").
 */
const GENERIC = new Set([
  "Music",
  "Musical instrument",
  "Speech",
  "Animal",
  "Domestic animals, pets",
  "Vehicle",
  "Mechanisms",
  "Tools",
  "Domestic sounds, home sounds",
  "Liquid",
  "Wood",
  "Glass",
  "Human sounds",
  "Human voice",
  "Inside, small room",
  "Generic impact sounds",
  "Surface contact",
]);

export function isGenericLabel(label: string): boolean {
  return GENERIC.has(label);
}

/** Plain names for labels that read awkwardly as a source name. */
const FRIENDLY: Record<string, string> = {
  "Walk, footsteps": "Footsteps",
  Speech: "Voices",
  "Male speech, man speaking": "Male voice",
  "Female speech, woman speaking": "Female voice",
  "Child speech, kid speaking": "Child's voice",
  Conversation: "Conversation",
  "Narration, monologue": "Voice",
  Television: "TV",
  Music: "Music",
  "Mechanical fan": "Fan",
  "Air conditioning": "Air conditioning",
  Hum: "Hum",
  Buzz: "Buzz",
  Engine: "Engine",
  Idling: "Engine idling",
  Vehicle: "Traffic",
  Car: "Car",
  "Traffic noise, roadway noise": "Traffic",
  "Water tap, faucet": "Water tap",
  "Toilet flush": "Toilet flush",
  Knock: "Knocking",
  Door: "Door",
  Slam: "Door slam",
  "Tick-tock": "Clock",
  "Domestic animals, pets": "Pet",
  Bark: "Dog barking",
  Meow: "Cat",
  Snoring: "Snoring",
  Whispering: "Whispering",
};

const CATEGORY_RULES: [RegExp, SourceCategory][] = [
  // People first: "Humming" would otherwise match the machine "hum" rule below.
  [
    /humming|whistling|singing|speech|voice|whisper|conversation|laughter|cough|sneeze|snoring|baby|child/i,
    "people",
  ],
  [
    /fan|air conditioning|refrigerator|microwave|blender|dishwasher|washing machine|vacuum|hair dryer|kettle|toaster|printer|electric shaver|tap|faucet|toilet|sink|frying|cutlery|dishes|tick|clock|alarm clock|beep/i,
    "appliance",
  ],
  [
    /hum|buzz|mains|pump|engine idling|mechanical|drill|hammer|sawing|power tool|creak|squeak|plumbing|pipe|radiator|elevator/i,
    "building",
  ],
  [/footsteps|walk|knock|door|slam|thump|thud|bang|television|music|stomp|furniture|chair/i, "neighbours"],
  [
    /vehicle|car|traffic|truck|bus|motorcycle|siren|aircraft|train|bird|wind|rain|thunder|horn|construction|church bell/i,
    "outside",
  ],
  [
    /speech|voice|whisper|conversation|laughter|cough|sneeze|snoring|baby|child|dog|bark|cat|meow|pet|animal|breathing|chewing/i,
    "people",
  ],
];

export function isSourceLabel(label: string): boolean {
  return !NOT_A_SOURCE.has(label);
}

export function friendlyName(label: string): string {
  return FRIENDLY[label] ?? label.split(",")[0];
}

export function categoryFor(label: string): SourceCategory {
  for (const [re, cat] of CATEGORY_RULES) if (re.test(label)) return cat;
  return "other";
}
