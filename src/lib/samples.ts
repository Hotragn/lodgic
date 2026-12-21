// Sample listings we wrote for real buildings, so a visitor without a listing can try Lodgic.
// The buildings and their records are real; the listing text, rent and features are not.
export type Sample = { id: string; label: string; text: string };

export const SAMPLES: Sample[] = [
  {
    id: "hk",
    label: "Studio in Hell's Kitchen",
    text: "Sample listing. Bright studio in Hell's Kitchen, 439 West 48th Street. $2,600/month, available February. Heat and hot water included. Laundry in the building. Contact the broker to see it.",
  },
  {
    id: "ch",
    label: "2BR in Crown Heights",
    text: "Sample listing. Bright 2BR in Crown Heights, 1226 Lincoln Place, Brooklyn. $2,900/month, available February. Heat and hot water included. Laundry in the building. Contact the broker to see it.",
  },
  {
    id: "as",
    label: "1BR in Astoria (a quiet one)",
    text: "Sample listing. Bright 1BR in Astoria, 21-52 Crescent Street, Queens. $2,300/month, available February. Heat and hot water included. Laundry in the building. Contact the broker to see it.",
  },
  {
    id: "lic",
    label: "Waterfront 1BR in Long Island City",
    text: "Sample listing. Waterfront 1BR in Long Island City, 47-05 Center Boulevard, Queens. $4,100/month, available February. Doorman, gym and roof deck. Contact the leasing office to see it.",
  },
];

export const isSample = (text: string) => SAMPLES.some((s) => s.text === text);
