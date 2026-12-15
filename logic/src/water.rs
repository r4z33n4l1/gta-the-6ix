// one water query for the simulation, the twin of the dhaka deck's
// water-physics.js: the same algorithm over the same numbers (water_data.rs,
// generated with deck/water-areas.js by scene/dhaka/water/areas.mjs). cities
// without water data ship the empty water_data.rs and every point is dry.
// see scene/dhaka/water-physics.md.
//
// plain f32 arithmetic and sqrt only, no transcendentals, so it is
// deterministic on every host. it needs nothing from exact_game, so
// `rustc --test logic/src/water.rs` checks it on its own.
#![allow(dead_code)]
#[path = "water_data.rs"]
mod data;

// a bank shelves from SHORE metres at the mapped edge, SLOPE metres deeper
// for every metre out, down to the area's own depth.
pub const SHORE: f32 = 0.3;
pub const SLOPE: f32 = 0.35;
// on foot: wading from WADE, swimming from SWIM, standing again below UNSWIM.
pub const WADE: f32 = 0.25;
pub const SWIM: f32 = 1.15;
pub const UNSWIM: f32 = 0.95;
// a car floats off its wheels in this much water.
pub const CAR_FLOAT: f32 = 0.7;
// a full dive takes the swimmer's eye this far under the surface.
pub const DIVE: f32 = 1.6;
// a car in the water floats for FLOAT seconds, then has settled by SETTLE.
pub const FLOAT: f32 = 3.;
pub const SETTLE: f32 = 9.;

pub const LAKE: u8 = 0;
pub const RIVER: u8 = 1;
pub const POND: u8 = 2;
pub const FLOOD: u8 = 3;
pub const DRY_KIND: u8 = 255;
pub const BRIDGE: u8 = 1;
pub const JETTY: u8 = 2;

// kind, surface y, deepest depth, flow [x, z], bounds [x0, z0, x1, z1], rings.
pub type Area = (u8, f32, f32, [f32; 2], [f32; 4], &'static [&'static [[f32; 2]]]);

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Water {
    pub wet: bool,
    pub surface: f32,
    pub depth: f32,
    pub flow: [f32; 2],
    pub kind: u8,
    // 0 open water, BRIDGE under a road or footbridge, JETTY on a pontoon.
    pub deck: u8,
}

impl Water {
    pub const DRY: Water = Water {
        wet: false,
        surface: 0.,
        depth: 0.,
        flow: [0., 0.],
        kind: DRY_KIND,
        deck: 0,
    };

    // open water (not under or on a deck) at least this deep.
    pub fn open(&self, depth: f32) -> bool {
        self.wet && self.deck == 0 && self.kind != FLOOD && self.depth >= depth
    }
}

impl Default for Water {
    fn default() -> Self {
        Water::DRY
    }
}

// the deepest dive a swimmer can make in this much water, 0 to 1.
pub fn deepest(depth: f32) -> f32 {
    ((depth - 0.45) / DIVE).clamp(0., 1.)
}

// how far a car in the water sits below the surface, t seconds after it went
// in: it floats with the doors at the waterline, then settles roof awash.
pub fn car_sink(t: f32) -> f32 {
    if t <= 0. {
        return 0.;
    }
    if t < FLOAT {
        return 0.3 + 0.06 * (t / FLOAT);
    }
    let u = ((t - FLOAT) / (SETTLE - FLOAT)).min(1.);
    0.36 + 0.82 * u * u * (3. - 2. * u)
}

// even-odd over every ring, so a hole (an island) is dry.
pub fn inside(rings: &[&[[f32; 2]]], x: f32, z: f32) -> bool {
    let mut hit = false;
    for ring in rings {
        let mut a = ring[ring.len() - 1];
        for &b in ring.iter() {
            if (a[1] > z) != (b[1] > z) && x < a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) {
                hit = !hit;
            }
            a = b;
        }
    }
    hit
}

fn segment2(x: f32, z: f32, a: [f32; 2], b: [f32; 2]) -> f32 {
    let (ex, ez) = (b[0] - a[0], b[1] - a[1]);
    let t = (((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez).max(1e-6)).clamp(0., 1.);
    let (dx, dz) = (x - (a[0] + ex * t), z - (a[1] + ez * t));
    dx * dx + dz * dz
}

// metres to the nearest mapped bank (any ring's edge).
pub fn shore_distance(rings: &[&[[f32; 2]]], x: f32, z: f32) -> f32 {
    let mut best = f32::INFINITY;
    for ring in rings {
        let mut a = ring[ring.len() - 1];
        for &b in ring.iter() {
            best = best.min(segment2(x, z, a, b));
            a = b;
        }
    }
    best.sqrt()
}

#[derive(Clone, Copy)]
pub struct Lakes {
    pub areas: &'static [Area],
    pub decks: &'static [[f32; 6]],
}

impl Default for Lakes {
    fn default() -> Self {
        Lakes {
            areas: data::AREAS,
            decks: data::DECKS,
        }
    }
}

// a clear street spot facing the dhaka gulshan lake, for the tests.
pub const PROBE: [f32; 3] = data::PROBE;

impl Lakes {
    pub fn is_empty(&self) -> bool {
        self.areas.is_empty()
    }

    // the water at a point. flood is the street floodwater there (hazards.rs
    // depth), which only counts where no mapped water is.
    pub fn at(&self, x: f32, z: f32, flood: f32) -> Water {
        let mut surface = f32::NEG_INFINITY;
        let mut depth = 0.;
        let mut main: Option<&Area> = None;
        for area in self.areas {
            let [x0, z0, x1, z1] = area.4;
            if x < x0 || x > x1 || z < z0 || z > z1 || !inside(area.5, x, z) {
                continue;
            }
            let d = area.2.min(SHORE + SLOPE * shore_distance(area.5, x, z));
            surface = surface.max(area.1);
            if main.is_none() || d > depth {
                main = Some(area);
                depth = d;
            }
        }
        let Some(main) = main else {
            if flood <= 0. {
                return Water::DRY;
            }
            // street floodwater stands on the street: its surface is its depth.
            return Water {
                wet: true,
                surface: flood,
                depth: flood,
                flow: [0., 0.],
                kind: FLOOD,
                deck: 0,
            };
        };
        let mut deck = 0;
        for &[ax, az, bx, bz, half, kind] in self.decks {
            let kind = kind as u8;
            if kind > deck && segment2(x, z, [ax, az], [bx, bz]) <= half * half {
                deck = kind;
            }
        }
        // a river runs slower in its shallows.
        let share = if main.2 > 0. { depth / main.2 } else { 0. };
        Water {
            wet: true,
            surface,
            depth,
            flow: [main.3[0] * share, main.3[1] * share],
            kind: main.0,
            deck,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SQUARE: &[[f32; 2]] = &[[0., 0.], [40., 0.], [40., 40.], [0., 40.]];
    const ISLAND: &[[f32; 2]] = &[[18., 18.], [22., 18.], [22., 22.], [18., 22.]];
    const RIVER_RING: &[[f32; 2]] = &[[100., 0.], [200., 0.], [200., 20.], [100., 20.]];
    const AREAS: &[Area] = &[
        (LAKE, -0.85, 3., [0., 0.], [0., 0., 40., 40.], &[SQUARE, ISLAND]),
        (RIVER, -0.12, 6., [0.4, 0.], [100., 0., 200., 20.], &[RIVER_RING]),
    ];
    const DECKS: &[[f32; 6]] = &[[10., -5., 10., 45., 3., 1.], [30., 0., 30., 6., 2., 2.]];
    const LAKES: Lakes = Lakes {
        areas: AREAS,
        decks: DECKS,
    };

    #[test]
    fn a_bank_shelves_to_the_lake_bottom() {
        let edge = LAKES.at(0.5, 30., 0.);
        assert!(edge.wet && (edge.depth - (SHORE + SLOPE * 0.5)).abs() < 1e-5, "{edge:?}");
        let middle = LAKES.at(5., 8., 0.);
        assert_eq!(middle.depth, 3.0f32.min(SHORE + SLOPE * 5.));
        assert_eq!(middle.surface, -0.85);
        assert_eq!(middle.kind, LAKE);
        assert_eq!(LAKES.at(-1., 30., 0.), Water::DRY);
    }

    #[test]
    fn an_island_is_dry_and_floods_only_count_on_land() {
        assert!(!LAKES.at(20., 20., 0.).wet);
        let flood = LAKES.at(60., 60., 0.4);
        assert!(flood.wet && flood.kind == FLOOD && flood.depth == 0.4 && flood.surface == 0.4);
        assert_eq!(LAKES.at(5., 8., 0.9).kind, LAKE);
    }

    #[test]
    fn decks_cover_bridges_and_jetties() {
        assert_eq!(LAKES.at(10.5, 30., 0.).deck, BRIDGE);
        assert_eq!(LAKES.at(30., 3., 0.).deck, JETTY);
        assert_eq!(LAKES.at(5., 30., 0.).deck, 0);
    }

    #[test]
    fn a_river_flows_fastest_in_its_deep_middle() {
        let middle = LAKES.at(150., 10., 0.);
        let shallow = LAKES.at(150., 1., 0.);
        assert_eq!(middle.kind, RIVER);
        assert!(middle.flow[0] > shallow.flow[0] && shallow.flow[0] > 0.);
    }

    #[test]
    fn a_car_floats_then_settles_lower() {
        assert_eq!(car_sink(0.), 0.);
        assert!(car_sink(1.) < car_sink(FLOAT + 1.));
        assert_eq!(car_sink(SETTLE), car_sink(SETTLE + 20.));
        assert!(car_sink(SETTLE) > 1. && car_sink(SETTLE) < 1.3);
    }

    #[test]
    fn the_shipped_data_is_well_formed() {
        let lakes = Lakes::default();
        for area in lakes.areas {
            assert!(area.0 <= POND && area.2 > 0. && area.1 < 0.5);
            for ring in area.5 {
                assert!(ring.len() >= 3);
            }
        }
        if !lakes.is_empty() {
            // the probe is a dry street with swimming water within 40 m.
            let [x, z, _] = PROBE;
            assert!(!lakes.at(x, z, 0.).wet);
            let near = (-40..=40).step_by(4).any(|u| {
                (-40..=40)
                    .step_by(4)
                    .any(|v| lakes.at(x + u as f32, z + v as f32, 0.).open(SWIM))
            });
            assert!(near);
        }
    }
}
