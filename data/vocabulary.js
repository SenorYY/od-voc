import { OD1_PART1 } from "./od1-part1.js";
import { OD1_PART2 } from "./od1-part2.js";
import { OD1_PART3 } from "./od1-part3.js";

// Oxford Discover Vocabulary Dataset
// OD1 is organized by Big Question pairs (Units 1–2 through Units 17–18).
// OD2 can be added as another level with individual units (Unit 1, Unit 2, ...).

export const VOCABULARY_DATA = {
  levels: [
    {
      id: "od1",
      name: "Oxford Discover 1",
      units: [...OD1_PART1, ...OD1_PART2, ...OD1_PART3]
    }
  ]
};
