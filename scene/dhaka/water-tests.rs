// staged as logic/tests/water.rs in the dhaka build: the real gulshan lake,
// driven through the public simulation with the deck's own inputs. PROBE is a
// clear street spot facing the lake (scene/dhaka/water/areas.mjs finds it).
use exact_game::{Args, Sim};
use toronto_drive_logic::{Options, TorontoDrive};

#[allow(dead_code)]
#[path = "../src/water_data.rs"]
mod data;
#[allow(dead_code)]
#[path = "../src/water.rs"]
mod water;

type Game = Sim<TorontoDrive>;

fn published(g: &Game, key: &str) -> String {
    g.world()
        .published(key)
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default()
}

fn numbers(g: &Game, key: &str) -> Vec<f32> {
    published(g, key)
        .split(',')
        .filter(|s| !s.is_empty())
        .map(|v| v.parse().unwrap())
        .collect()
}

// swim, dive, surface, depth, kind, sunk, car surface, splashes.
fn water(g: &Game) -> Vec<f32> {
    numbers(g, "water")
}

#[test]
fn a_car_driven_into_the_gulshan_lake_floats_stalls_and_its_driver_swims_ashore() {
    let [x, z, heading] = data::PROBE;
    let grid = format!("{x},{z},{heading}");
    let mut g: Game = Sim::new(Options {
        grid: grid.clone(),
        ..Options::default()
    })
    .unwrap();
    let start = numbers(&g, "pose");
    assert!((start[0] - x).abs() < 0.01 && (start[1] - z).abs() < 0.01, "{start:?}");
    assert_eq!(published(&g, "water"), "");

    // full throttle off the street and into the lake.
    g.key_down("KeyW");
    let mut entered = false;
    for _ in 0..80 {
        g.run(100.);
        if water(&g).get(5).is_some_and(|&sunk| sunk > 0.) {
            entered = true;
            break;
        }
    }
    g.key_up("KeyW");
    assert!(entered, "the car never reached the water: {:?}", numbers(&g, "pose"));
    let w = water(&g);
    assert_eq!(w[7], 1., "one splash");
    assert!(w[3] >= 0.7, "deep enough to float: {w:?}");

    // it slows sharply, floats, settles and stays stalled.
    g.hold("KeyW", 3000.);
    let p = numbers(&g, "pose");
    assert!(p[7].abs() < 0.1, "speed {}", p[7]);
    assert_eq!(p[11], 0., "the engine has stalled");
    g.run(8000.);
    let w = water(&g);
    assert_eq!(w[5], 9., "settled after nine seconds: {w:?}");
    let parked = numbers(&g, "pose");

    // out of the car and swimming.
    g.tap("KeyE");
    g.run(300.);
    let p = numbers(&g, "pose");
    assert_eq!(p[6], 1., "on foot");
    if water(&g)[0] != 1. {
        g.hold("KeyW", 1500.);
    }
    let w = water(&g);
    assert_eq!(w[0], 1., "swimming: {w:?}");
    // the car stays where it settled.
    assert_eq!(&numbers(&g, "pose")[3..6], &parked[3..6]);

    // turn back to the street and swim until standing on the bank again.
    g.hold("KeyA", 1850.);
    g.key_down("KeyW");
    let mut ashore = false;
    for _ in 0..400 {
        g.run(100.);
        if water(&g).first().is_none_or(|&swim| swim == 0.) {
            ashore = true;
            break;
        }
    }
    g.key_up("KeyW");
    assert!(ashore, "still swimming: {:?}", water(&g));
    g.hold("KeyW", 1500.);
    assert!(water(&g).get(3).is_none_or(|&depth| depth < 0.95));

    // restart brings the car back, dry, to where it started.
    let options = Options {
        grid,
        restart: true,
        ..Options::default()
    };
    g.bind(&options.values(), None).unwrap();
    g.run(34.);
    assert_eq!(numbers(&g, "pose"), start);
    assert_eq!(published(&g, "water"), "");
}

// the deck's water-physics.js wrote these answers (scene/dhaka/water/parity.csv);
// the simulation must give the same ones at the same points.
#[test]
fn rust_and_the_deck_agree_on_the_water() {
    let lakes = water::Lakes::default();
    let mut wet = 0;
    for line in include_str!("water-parity.csv").lines().skip(1) {
        let v: Vec<f32> = line.split(',').map(|s| s.parse().unwrap()).collect();
        let w = lakes.at(v[0], v[1], 0.);
        assert_eq!(w.wet, v[2] == 1., "{line}");
        assert!((w.depth - v[3]).abs() < 2e-3, "{line}: {}", w.depth);
        if w.wet {
            wet += 1;
            assert_eq!(w.surface, v[4], "{line}");
            assert_eq!(w.kind as f32, v[5], "{line}");
            assert_eq!(w.deck as f32, v[6], "{line}");
        }
    }
    assert!(wet > 100);
}
