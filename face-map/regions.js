// Region groupings over the 468-node face mesh, so a comparison can be read
// part by part instead of as one number. Indices follow the MediaPipe face mesh
// topology; "image left" is the side of the picture, not the subject's left.

export const SCORED_NODES = 468;

export const REGIONS = {
  'Jaw & chin': [
    172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397, 288, 361, 323,
    454, 356, 389, 251, 284, 332, 297, 338, 10, 109, 67, 103, 54, 21, 162, 127, 234,
    93, 132, 58,
  ],
  'Brow — image left': [46, 53, 52, 65, 55, 107, 66, 105, 63, 70],
  'Brow — image right': [276, 283, 282, 295, 285, 336, 296, 334, 293, 300],
  'Eye — image left': [
    33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246,
  ],
  'Eye — image right': [
    263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466,
  ],
  Nose: [
    168, 6, 197, 195, 5, 4, 1, 2, 98, 327, 326, 294, 278, 344, 440, 275, 274, 45,
    220, 115, 48, 64, 129, 209, 49, 131, 198, 217, 126, 236, 3, 51, 281, 248, 456,
    363, 420, 360, 279, 358, 429, 260, 286, 331, 289, 305, 290, 250, 309, 438,
  ],
  Lips: [
    61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 308, 324, 318, 402, 317, 14,
    87, 178, 88, 95, 185, 40, 39, 37, 0, 267, 269, 270, 409, 415, 310, 311, 312, 13,
    82, 81, 80, 191, 78,
  ],
};

// Everything the named groups miss, so the table always accounts for all 468 nodes.
export function regionsWithComplement() {
  const used = new Set();
  for (const ids of Object.values(REGIONS)) {
    for (const id of ids) used.add(id);
  }
  const rest = [];
  for (let i = 0; i < SCORED_NODES; i += 1) {
    if (!used.has(i)) rest.push(i);
  }
  return { ...REGIONS, 'Rest of mesh': rest };
}

export function regionLookup(regions) {
  const lookup = new Array(SCORED_NODES).fill('Rest of mesh');
  for (const [name, ids] of Object.entries(regions)) {
    for (const id of ids) {
      if (id < SCORED_NODES) lookup[id] = name;
    }
  }
  return lookup;
}
