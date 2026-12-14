export const HASHLINE_NIBBLES = "ZPMQVRWSNKTXJBYH";

export const HASHLINE_DICT = Array.from({ length: 256 }, (_, index) => {
  const high = index >>> 4;
  const low = index & 0x0f;
  return `${HASHLINE_NIBBLES[high]}${HASHLINE_NIBBLES[low]}`;
});

export const HASHLINE_REF_PATTERN =
  /^([0-9]+)#([ZPMQVRWSNKTXJBYH]{2})(?:#([ZPMQVRWSNKTXJBYH]{2}))?$/;
export const HASHLINE_OUTPUT_PATTERN =
  /^([0-9]+)#([ZPMQVRWSNKTXJBYH]{2})(?:#([ZPMQVRWSNKTXJBYH]{2}))?\|(.*)$/;
