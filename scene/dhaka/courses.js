// game coordinates in metres south and west of gulshan 1 circle (23.7806 n, 90.4168 e):
// x = (23.7806 - lat) * 111100 and z = (90.4168 - lon) * 101900. traffic keeps left, so
// the grid sits on the northbound carriageway of gulshan avenue facing gulshan 2 and banani.
export const start = [-55.94, 19.73];
export const heading = -1.5142661;
export const destination = [-1084.6, 942.4];
export const destinationName = "Banani Road 11";

const gulshan2 = [-1571.51, 261.13];
const bridge = [-1032.77, 462.88];
const kemal = [-1504.45, 455.05];
const nations = [-1784.63, -297.25];
const plaza = [872.9, 178.36];
// the kerb outside police plaza concord's doors (landmarks.js: kerb).
const concord = [849.03, 113.01];
const rampura = [1281, -592];
// the badda link road crosses gulshan lake on separate westbound and eastbound carriageways.
const lake = [-5.57, -425.2];
const lakeEast = [-4.97, -374.28];
// kamal ataturk to kakoli, the airport road south, then road 11 back over the bridge.
const banani = [[-1501.66, 1395.62], [-1446.66, 1618.73], [-1124.35, 1147.08], [-1118.18, 467.59]];

export const landmarks = [
  [...destination, destinationName],
  [...gulshan2, "Gulshan 2 Circle"],
  [...bridge, "Banani Lake"],
  [...nations, "UN Circle"],
  [...plaza, "Hatirjheel"],
  [...concord, "Police Plaza Concord"],
  [...lake, "Gulshan Lake"],
  [-1082.66, 231.76, "Azad Mosque"],
  [-2376.71, 694.49, "Gulshan Lake Park"],
  [-2460.67, -282.18, "Baridhara"],
  [128.42, 1234.54, "Mohakhali"],
];
export const streets = [
  "Gulshan Ave",
  "Kamal Ataturk Ave",
  "Road 11",
  "Road 27",
  "Road 34",
  "Road 35",
  "Banani Bridge",
  "Felani Ave",
  "UN Road",
  "Park Road",
  "Bir Uttam Mir Shawkat Sarak",
  "Bir Uttam A. K. Khandakar Road",
  "Gulshan Badda Link Road",
  "Bir Uttam Rafiqul Islam Ave",
  "Hatirjheel Link Road",
  "New Airport Road",
];

// the three solo modes use fixed ids shared by the simulation and race menu.
export const trials = [
  ["eaton", destinationName, [start, [-628.76, -7.37], [-760, 165], destination]],
  ["quay", "Gulshan Avenue sprint", [start, [-1241.26, 133.6]]],
  ["circuit", "Gulshan–Banani loop", [start, gulshan2, ...banani, start]],
];

export const entries = [
  {
    id: "avenue",
    name: "Avenue Dash",
    district: "Gulshan",
    difficulty: "rookie",
    brief:
      "Race north up Gulshan Avenue. Keep left through Gulshan 2 Circle and hold the lead to the lake park.",
    points: [[-303.47, -4.94], gulshan2, [-2396, 561]],
  },
  {
    id: "lakeside",
    name: "Over Banani Lake",
    district: "Gulshan",
    difficulty: "rookie",
    brief:
      "Cut across from Gulshan Avenue to the Banani bridge. Brake for the bend off the water, then run Road 11 out to Kakoli.",
    points: [[-628.76, -7.37], [-760, 165], bridge, [-1181.37, 1585.64]],
  },
  {
    id: "jheel",
    name: "Hatirjheel Run",
    district: "Hatirjheel",
    difficulty: "club",
    brief:
      "Drop down the link road from Gulshan 1 to Police Plaza. Follow the curves of the lake and finish on the Rampura bridge.",
    points: [[209, 4], [890, 82], [1003, -182], rampura],
  },
  {
    id: "embassy",
    name: "Embassy Row",
    district: "Baridhara",
    difficulty: "club",
    brief:
      "Start on UN Road and race through the diplomatic zone. Turn onto Park Road beside the lake and sprint to Notun Bazar.",
    points: [[-1841, -234], [-2014, -185], [-2425, -164], [-2517, -477], [-2009, -567], [-1886, -588]],
  },
  {
    id: "kakoli",
    name: "Kakoli Laps",
    district: "Banani",
    difficulty: "pro",
    laps: 2,
    brief:
      "Two laps of Banani. Run Kamal Ataturk to Kakoli, swing south onto the airport road and come back along Road 11 over the bridge.",
    points: [kemal, ...banani, kemal],
  },
  {
    id: "dhaka",
    name: "Dhaka Grand Prix",
    district: "Tejgaon",
    difficulty: "pro",
    unlock: 8,
    brief:
      "Start by Hatirjheel and charge up Gulshan Avenue. Lap Banani via Kakoli, then cross back to finish over Gulshan Lake.",
    points: [[786, 90], gulshan2, ...banani, [-44.32, 7.47], lakeEast],
  },
  {
    id: "gulbanani",
    name: "Gulshan–Banani Sprint",
    district: "Gulshan 2",
    difficulty: "rookie",
    brief:
      "Launch up Gulshan Avenue, take Gulshan 2 Circle hard left and flat out along Kamal Ataturk to the Kakoli crossing.",
    points: [[-1250, 140], gulshan2, kemal, banani[0]],
  },
  {
    id: "airport",
    name: "Airport Road Dash",
    district: "Banani",
    difficulty: "club",
    brief:
      "A straight-line drag up New Airport Road from Chairman Bari past Kakoli. Hold the throttle and thread the buses to the Army Stadium.",
    points: [[-830, 1730], [-1250, 1664], [-2654, 1465]],
  },
  {
    id: "jheelloop",
    name: "Hatirjheel Loop",
    district: "Hatirjheel",
    difficulty: "pro",
    brief:
      "From Police Plaza run the lakeside link road down to the Rampura end, cut back over Gulshan Lake on the Badda link and close the loop at the plaza.",
    points: [[700, 60], [1003, -182], [1136, -620], lake, [209, 4], [700, 60]],
  },
  {
    id: "kacchi",
    name: "Kacchi Run",
    district: "Gulshan 1",
    type: "delivery",
    limit: 160,
    objective: "Wedding dinner",
    brief:
      "Pots of kacchi biryani are loaded and the guests are seated. Get them through Gulshan 2 to a wedding on Banani Road 11.",
    points: [start, gulshan2, destination],
  },
  {
    id: "concord",
    name: "Plaza Drop",
    district: "Gulshan 1",
    type: "delivery",
    limit: 150,
    objective: "Police Plaza Concord",
    brief:
      "A boutique order is boxed up at Gulshan 2. Bring it down Gulshan Avenue and round to the doors of Police Plaza Concord before the shutters come down.",
    points: [[-1503.27, 210.49], concord],
  },
  {
    id: "doi",
    name: "Mishti Doi",
    district: "Badda",
    type: "fragile",
    limit: 170,
    brief:
      "Clay pots of mishti doi are stacked in the back. Cross Gulshan Lake from Badda and deliver them to Gulshan 2 in one piece.",
    points: [[-8, -705], lake, gulshan2],
  },
  {
    id: "link",
    name: "Link Road Flat Out",
    district: "Tejgaon",
    type: "speed",
    target: 125,
    brief:
      "Reach 125 km/h on the Tejgaon–Gulshan link road. Push past Police Plaza for extra stars at 155 and 175.",
    points: [[49, -13], [1104, 1171]],
  },
  {
    id: "banani",
    name: "Banani Blocks",
    district: "Banani",
    type: "drift",
    target: 2,
    brief:
      "Link the square corners of the Banani blocks off Road 11. Hold two seconds of clean slides in total. Tap Space to start a slide.",
    points: [[-1060.57, 782.69], [-1435, 838], [-1700, 1150]],
  },
  {
    id: "tea",
    name: "Embassy Tea Set",
    district: "Gulshan 2",
    type: "fragile",
    limit: 125,
    brief:
      "A porcelain tea set is due at a Baridhara residence. Ease around UN Circle and keep every cup whole.",
    points: [[-1400, 190], [-2460.67, -282.18]],
  },
  {
    id: "carpool",
    name: "Office Carpool",
    district: "Mohakhali",
    type: "shuttle",
    limit: 285,
    brief:
      "Pick up two colleagues on Gulshan Avenue, at Gulshan 2 and near Gulshan 1. Stop at both, then reach the Mohakhali office.",
    points: [[-2002.77, 412.57], [-1503.27, 210.49], [-496.81, -27.38], [-24, 1460]],
  },
];
