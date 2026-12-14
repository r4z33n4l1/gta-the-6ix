// named pickup and drop-off points for ride-hail and rickshaw fares, in game
// metres south (x) and west (z) of gulshan 1 circle. each point was snapped to
// the nearest openstreetmap road of the right kind: car and cng stands sit on
// through roads, rickshaw stands on the side roads rickshaws are allowed on.
// the names are real neighbourhoods and streets; the apps are fictional.
export const carStands = [
  { id: "gulshan1", en: "Gulshan 1 Circle", bn: "গুলশান ১ গোলচত্বর", at: [8.1, -2.9] },
  { id: "gulshan2", en: "Gulshan 2 Circle", bn: "গুলশান ২ গোলচত্বর", at: [-1558, 311.8] },
  { id: "banani11", en: "Banani Road 11", bn: "বনানী রোড ১১", at: [-1082.4, 927.6] },
  { id: "kakoli", en: "Kakoli", bn: "কাকলী", at: [-1446.7, 1618.7] },
  { id: "plaza", en: "Police Plaza", bn: "পুলিশ প্লাজা", at: [872.9, 178.4] },
  { id: "jheelpark", en: "Hatirjheel Park", bn: "হাতিরঝিল পার্ক", at: [1017.7, -500.7] },
  { id: "shahjadpur", en: "Shahjadpur", bn: "শাহজাদপুর", at: [-1277.6, -759.6] },
  { id: "notunbazar", en: "Notun Bazar", bn: "নতুন বাজার", at: [-1989.6, -725.4] },
  { id: "baridhara", en: "Baridhara", bn: "বারিধারা", at: [-2462.8, -289.3] },
  { id: "badda", en: "Middle Badda", bn: "মধ্য বাড্ডা", at: [-25.4, -950.7] },
  { id: "niketan", en: "Niketan", bn: "নিকেতন", at: [806.8, 737.5] },
  { id: "chairmanbari", en: "Chairman Bari", bn: "চেয়ারম্যান বাড়ি", at: [-843.1, 1641.1] },
  { id: "mohakhali", en: "Mohakhali", bn: "মহাখালী", at: [128.42, 1234.54] },
  { id: "uncircle", en: "UN Circle", bn: "ইউএন গোলচত্বর", at: [-1784.63, -297.25] },
  { id: "azad", en: "Azad Mosque", bn: "আজাদ মসজিদ", at: [-1082.66, 231.76] },
];

export const rickshawStands = [
  { id: "r-banani10b", en: "Banani Road 10B", bn: "বনানী রোড ১০বি", at: [-1082, 942.8] },
  { id: "r-banani6", en: "Banani Road 6", bn: "বনানী রোড ৬", at: [-1301.8, 1504.7] },
  { id: "r-banani13", en: "Banani Road 13", bn: "বনানী রোড ১৩", at: [-1273.2, 1326.3] },
  { id: "r-banani7", en: "Banani Road 7", bn: "বনানী রোড ৭", at: [-1116.3, 1538.3] },
  { id: "r-banani27", en: "Banani Road 27", bn: "বনানী রোড ২৭", at: [-1495.7, 834.2] },
  { id: "r-gulshan103", en: "Gulshan Road 103", bn: "গুলশান রোড ১০৩", at: [-1276.9, 125.8] },
  { id: "r-azad", en: "Azad Mosque gate", bn: "আজাদ মসজিদ গেট", at: [-1083.4, 203.3] },
  { id: "r-park", en: "Justice Shahabuddin Park", bn: "বিচারপতি সাহাবুদ্দিন পার্ক", at: [-1946.8, 88.8] },
  { id: "r-lakepark", en: "Gulshan Lake Park", bn: "গুলশান লেক পার্ক", at: [-2260.2, 712.7] },
];

// fictional riders. first names only.
export const passengers = [
  ["Nusrat", "নুসরাত"],
  ["Rafiq", "রফিক"],
  ["Tanvir", "তানভীর"],
  ["Farzana", "ফারজানা"],
  ["Arif", "আরিফ"],
  ["Sadia", "সাদিয়া"],
  ["Imran", "ইমরান"],
  ["Mitu", "মিতু"],
  ["Shakil", "শাকিল"],
  ["Rumana", "রুমানা"],
  ["Jamal", "জামাল"],
  ["Lipi", "লিপি"],
];
