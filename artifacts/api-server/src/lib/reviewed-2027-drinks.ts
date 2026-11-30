// SHA-256 fingerprints of the complete 24 drink objects in
// release-artifacts/drinks-2027/drinks-bundle.json. Stable object-key ordering
// is used before hashing; arrays and every text/nutrition/photo field remain
// significant. Regenerate only after the reviewed source bundle is approved.
import { createHash } from "node:crypto";

export type ReviewedDrinkFingerprint = { id: string; sha256: string };

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stable(object[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function fingerprintReviewedDrink(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}

export const REVIEWED_2027_DRINKS: Record<
  string,
  readonly [ReviewedDrinkFingerprint, ReviewedDrinkFingerprint]
> = {
  "2027-01": [
    { id: "drink-2027-january-smoothie", sha256: "640f1c575798ac68ae2c8bc2311e0b0bc16a5b5329e51e04caf41ae6ba68cef8" },
    { id: "drink-2027-january-water", sha256: "6fcd9c064e38836f5dfa052c515205a249262ca00a454332d2e420fb621422e0" },
  ],
  "2027-02": [
    { id: "drink-2027-february-smoothie", sha256: "8c6150765fdadef9747a0789c89c57be37dbeca7d0036750dd31f5089ca59e04" },
    { id: "drink-2027-february-water", sha256: "0360be48276a48f8c7a5c9a0182e7a357c03fb38c11dd7047fe0d5dbe206869f" },
  ],
  "2027-03": [
    { id: "drink-2027-march-smoothie", sha256: "57452acedefb9aeb5e33d9ef5e4c66123a69f23b1e09663faaa2d1cc14a2b9e9" },
    { id: "drink-2027-march-water", sha256: "22ea3213f0a91962ce922161f3e8297e8e43b74fd22e0dde7657e20405b6830f" },
  ],
  "2027-04": [
    { id: "drink-2027-april-smoothie", sha256: "b3f7302d8d9808a9dd45b2e1ed88adfd16faabef8b737f88bb7ffcd12bbd25f1" },
    { id: "drink-2027-april-water", sha256: "1816b8d0cfa40a3d712af3cce3e342f19f4ed0fcd97a808b54e90943ec834e65" },
  ],
  "2027-05": [
    { id: "drink-2027-may-smoothie", sha256: "4d44a8284f1aa4d2b5f7d02015d460e074f35a7e012058bb928560e6a0582d22" },
    { id: "drink-2027-may-water", sha256: "ba4909df19de0971e5b2f219d5810f1590d8b4c20faa7e61359f60cd48530d28" },
  ],
  "2027-06": [
    { id: "drink-2027-june-smoothie", sha256: "b022051f466e7835bfd965342b2d8938962093cd33aa4ab30bfa8c8b68183745" },
    { id: "drink-2027-june-water", sha256: "679ecc817160a549b373a1e54f92c91cca549fdffa1c28d169a653d976403e4e" },
  ],
  "2027-07": [
    { id: "drink-2027-july-smoothie", sha256: "78a935aa6252c19c2dbb9528661254530d8ed00d5fa677d7475c45a4627c8d82" },
    { id: "drink-2027-july-water", sha256: "174312d60de413246092f99158e42f92d7a1e1376d00d82017416557c718df9e" },
  ],
  "2027-08": [
    { id: "drink-2027-august-smoothie", sha256: "bc7d78d8bf72f125eca39980e2faaf6c657367067263aa41f692da420d38c9f2" },
    { id: "drink-2027-august-water", sha256: "00ee01fd8d039aae35ee25d0b6628f0b873d77ccfb690f7f964ddb8927f43d04" },
  ],
  "2027-09": [
    { id: "drink-2027-september-smoothie", sha256: "b2f9bae2141489dbcf1c0a28a6489b2180dc82e5dd95e8a3ce29e0f740d6d05b" },
    { id: "drink-2027-september-water", sha256: "b3fa9c153137ff765667ddffdfd8c898d3ae29837e4b6329503c3ddc5720d74c" },
  ],
  "2027-10": [
    { id: "drink-2027-october-smoothie", sha256: "00ec1a6b993cd9ce44f8c5d45ca01d1d839972bbf18cb6cd0d750d36e40408db" },
    { id: "drink-2027-october-water", sha256: "325e32c2ab2dd03fdbc5eaedea51cce90b0eb1c271bd67644730ccd826d82df9" },
  ],
  "2027-11": [
    { id: "drink-2027-november-smoothie", sha256: "f49d37cf8ca71e956535bb40a39b8e3d75adbf8d9adbc79f48303abe1e347525" },
    { id: "drink-2027-november-water", sha256: "070ceb035d860b51979c2667e8d3b51007b6087e85946f364c7605a01d205c35" },
  ],
  "2027-12": [
    { id: "drink-2027-december-smoothie", sha256: "9f8668adac6224ac970593f35a429beeee1f80e5c1966d53d3a0a3b5d7cd98e7" },
    { id: "drink-2027-december-water", sha256: "d7f0d02b5326dfb52245d6fa750a10af773adb635f226d3605c742de72d22676" },
  ],
};