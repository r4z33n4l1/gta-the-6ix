// staged as logic/tests/journey.rs. use the same generated survey as the game
// for coordinates, and drive the public simulation via the deck's live inputs.
use exact_game::{Args, Sim};
use toronto_drive_logic::{Options, TorontoDrive};

#[allow(dead_code)]
#[path = "../src/airports.rs"]
mod airports;
#[allow(dead_code, unused_imports)]
#[path = "../src/location.rs"]
mod location;

use airports::{BOUNDS, RUNWAYS};
use location::{ACCESS, GATES, START};

type Game = Sim<TorontoDrive>;

fn game() -> Game {
    Sim::new(Options::default()).unwrap()
}

fn journey(g: &mut Game, command: String) {
    let options = Options {
        journey: format!("{},{command}", g.world().tick() + 1),
        ..Options::default()
    };
    g.bind(&options.values(), None).unwrap();
    g.run(17.);
}

fn tap(g: &mut Game, key: &str) {
    g.tap(key);
    g.run(34.);
}

fn published(g: &Game, key: &str) -> String {
    g.world().published(key).unwrap().as_str().unwrap().into()
}

fn fields<const N: usize>(g: &Game, key: &str) -> [f32; N] {
    let text = published(g, key);
    let values: Vec<f32> = text
        .split(',')
        .map(|field| {
            field
                .parse()
                .unwrap_or_else(|_| panic!("invalid {key} payload: {text:?}"))
        })
        .collect();
    assert!(values.iter().all(|v| v.is_finite()), "{key}: {text}");
    values.try_into().unwrap()
}

fn in_bounds(x: f32, z: f32) {
    let [north, east, south, west] = BOUNDS;
    assert!(
        (north..south).contains(&x) && (east..west).contains(&z),
        "({x}, {z}) outside {BOUNDS:?}"
    );
}

fn near(x: f32, z: f32, target_x: f32, target_z: f32) {
    assert!(
        (x - target_x).hypot(z - target_z) < 0.1,
        "expected ({target_x}, {target_z}), got ({x}, {z})"
    );
}

fn ground(g: &Game) -> [f32; 15] {
    assert!(published(g, "flight").is_empty(), "expected ground mode");
    let p = fields(g, "pose");
    in_bounds(p[0], p[1]);
    in_bounds(p[3], p[4]);
    p
}

fn plane(g: &Game, strip: usize, jet: u8, phase: u8) -> [f32; 16] {
    let p = fields(g, "flight");
    in_bounds(p[0], p[2]);
    assert_eq!(
        [p[12], p[11], p[9]],
        [strip as f32, jet as f32, phase as f32],
        "flight {p:?}"
    );
    p
}

#[test]
fn fly_shortcut_boards_the_primary_jet_and_keeps_the_prop_available() {
    let mut g = game();
    tap(&mut g, "KeyF");
    plane(&g, 0, 1, 0);
    tap(&mut g, "KeyY");
    plane(&g, 0, 0, 0);
}

#[test]
fn survey_includes_every_airport_and_its_road_connection() {
    // catch a missing secondary airport, even if the remaining strips all work.
    let app = include_str!("../../app.json");
    let expected: &[(&str, usize)] = if app.contains("com.exact.midtown-drive") {
        &[("JFK", 4), ("LGA", 2), ("EWR", 3)]
    } else if app.contains("com.exact.dubai-drive") {
        &[("DXB", 2), ("DWC", 2)]
    } else if app.contains("com.exact.sf-drive") {
        &[("SFO", 4), ("OAK", 4)]
    } else if app.contains("com.exact.beirut-drive") {
        &[("BEY", 3)]
    } else if app.contains("com.exact.dhaka-drive") {
        &[("DAC", 1)]
    } else {
        panic!("unknown regional edition");
    };
    assert_eq!(ACCESS.len(), expected.len());
    assert_eq!(GATES.len(), expected.len());
    let mut g = game();
    let start = ground(&g);
    near(start[0], start[1], START.x, START.y);
    for (airport, &(code, count)) in expected.iter().enumerate() {
        let mut strips = RUNWAYS
            .iter()
            .enumerate()
            .filter(|(_, r)| r[5] == airport as f32);
        assert_eq!(strips.clone().count(), count, "{code}");
        let (first, _) = strips.next().unwrap();
        let [x, z, h] = ACCESS[airport];
        let [gx, gz] = GATES[airport];
        journey(&mut g, format!("drive,{x},{z},{h}"));
        let driver = ground(&g);
        near(driver[0], driver[1], x, z);
        assert_eq!(driver[6], 0.);
        journey(&mut g, format!("walk,{gx},{gz},{h}"));
        let walker = ground(&g);
        near(walker[0], walker[1], gx, gz);
        assert_eq!(walker[6], 1.);
        journey(&mut g, format!("taxi,{first},1"));
        g.run(250.);
        let taxi = plane(&g, first, 1, 0);
        near(taxi[0], taxi[2], gx, gz);
        tap(&mut g, "KeyF");
        assert_eq!(ground(&g), walker, "{code} gate return");
        journey(&mut g, format!("cruise,{gx},{gz},0,1400"));
        plane(&g, first, 1, 2);
    }
}

fn hold_to_stop(g: &mut Game, approach: [f32; 16]) {
    let [x, z, ..] = RUNWAYS[approach[12] as usize];
    let remaining = (approach[0] - x).hypot(approach[2] - z);
    // allow time to flare and brake after reaching the threshold.
    g.hold("Space", (f64::from(remaining / approach[6]) + 27.) * 1000.);
}

#[test]
fn landing_and_restart_use_the_airports_preferred_directions() {
    let beirut = include_str!("../../app.json").contains("com.exact.beirut-drive");
    for (i, &[x, z, u, v, _, _]) in RUNWAYS.iter().enumerate() {
        for jet in [0u8, 1] {
            if jet == 1 && (u - x).hypot(v - z) < 1700. {
                continue;
            }
            let mut g = game();
            journey(&mut g, format!("fly,{i},{jet}"));
            plane(&g, i, jet, 0);
            let departure = if beirut { 0 } else { i };
            let arrival = if beirut { 2 } else { i };
            tap(&mut g, "KeyL");
            let inbound = plane(&g, arrival, jet, 2);
            if beirut {
                assert!(inbound[3].sin() > 0.99, "southbound approach: {inbound:?}");
            }
            hold_to_stop(&mut g, inbound);
            plane(&g, arrival, jet, 4);
            tap(&mut g, "KeyX");
            let outbound = plane(&g, departure, jet, 0);
            if beirut {
                assert!(outbound[3].sin() < -0.8, "northbound takeoff: {outbound:?}");
                tap(&mut g, "KeyL");
                tap(&mut g, if jet == 1 { "KeyY" } else { "KeyP" });
                plane(&g, departure, 1 - jet, 0);
            }
        }
    }
}

#[test]
fn beirut_flyover_crosses_the_corniche_before_the_pilot_lands() {
    if !include_str!("../../app.json").contains("com.exact.beirut-drive") {
        return;
    }
    for jet in [0u8, 1] {
        let mut g = game();
        journey(&mut g, format!("fly,0,{jet}"));
        tap(&mut g, "KeyL");
        let start = plane(&g, 2, jet, 2);
        assert!(start[0] < -3200. && (500.0..520.0).contains(&start[1]));
        assert!((1800.0..1950.0).contains(&start[2]));
        g.run(2_400_000. / f64::from(start[6]));
        let shore = plane(&g, 2, jet, 2);
        assert!((-990.0..-880.0).contains(&shore[0]), "corniche {shore:?}");
        assert!((375.0..395.0).contains(&shore[1]) && shore[8] < -3.);
        tap(&mut g, "Digit6");
        g.run(6000.);
        let handoff = plane(&g, 2, jet, 2);
        assert!((69.0..86.0).contains(&handoff[1]), "handoff {handoff:?}");
        assert_eq!(handoff[14], 1.);
        hold_to_stop(&mut g, handoff);
        plane(&g, 2, jet, 4);

        for key in ["ArrowUp", "KeyD", "KeyW"] {
            tap(&mut g, "KeyL");
            tap(&mut g, "Digit4");
            assert_eq!(plane(&g, 2, jet, 2)[14], 8.);
            g.hold(key, 1500.);
            let manual = plane(&g, 2, jet, 2);
            assert_eq!(manual[14], 1., "{key} must restore normal speed");
            match key {
                "ArrowUp" => assert!(manual[8] > 0.),
                "KeyD" => assert!(manual[5].abs() > 0.1),
                _ => assert!(manual[7] > 0.8),
            }
            g.run(6000.);
            assert!(
                plane(&g, 2, jet, 2)[8].abs() < 0.1,
                "{key} must cancel guidance"
            );
        }
    }
}

#[test]
fn every_compatible_aircraft_takes_off_and_returns_to_its_driver() {
    for (i, &[x, z, u, v, width, site]) in RUNWAYS.iter().enumerate() {
        in_bounds(x, z);
        in_bounds(u, v);
        let length = (x - u).hypot(z - v);
        assert!(
            length >= 1000. && width > 0. && (site as usize) < ACCESS.len(),
            "strip {i}"
        );
        for jet in [0u8, 1] {
            let mut g = game();
            let driver = ground(&g);
            journey(&mut g, format!("fly,{i},{jet}"));
            if jet == 1 && length < 1700. {
                assert_eq!(ground(&g), driver, "short strip {i} accepted a jet");
                continue;
            }
            let ready = plane(&g, i, jet, 0);
            near(
                ready[0],
                ready[2],
                x + (u - x) * 55. / length,
                z + (v - z) * 55. / length,
            );
            g.key_down("KeyW");
            g.run(1800.);
            let rolling = plane(&g, i, jet, 1);
            assert!(
                rolling[6] > 0. && rolling[1] == 0.,
                "strip {i}: {rolling:?}"
            );
            g.run(if jet == 1 { 25700. } else { 18200. });
            g.key_up("KeyW");
            let airborne = plane(&g, i, jet, 2);
            assert!(
                airborne[1] > 4. && airborne[8] > 4.,
                "strip {i}: {airborne:?}"
            );
            assert_eq!(fields::<15>(&g, "pose"), driver);
            tap(&mut g, "KeyF");
            assert_eq!(ground(&g), driver, "strip {i} airborne return");
        }
    }
}

#[test]
fn every_assisted_approach_stops_on_its_strip_and_disembarks_at_its_terminal() {
    for (i, &[x, z, u, v, width, site]) in RUNWAYS.iter().enumerate() {
        let length = (x - u).hypot(z - v);
        let [tx, tz, _] = ACCESS[site as usize];
        for jet in [0u8, 1] {
            if jet == 1 && length < 1700. {
                continue;
            }
            let mut g = game();
            journey(&mut g, format!("approach,{i},{jet}"));
            let approach = plane(&g, i, jet, 2);
            assert!(
                approach[1] > 70. && approach[8] < 0.,
                "strip {i}: {approach:?}"
            );
            let range = (approach[0] - x).hypot(approach[2] - z);
            let scenic =
                include_str!("../../app.json").contains("com.exact.beirut-drive") && i == 2;
            let expected = if scenic { 9500. } else { approach[6] * 20. };
            assert!((range - expected).abs() < 3., "strip {i}: {range}");
            hold_to_stop(&mut g, approach);
            let landed = plane(&g, i, jet, 4);
            assert_eq!([landed[1], landed[6], landed[7], landed[8]], [0.; 4]);
            let (dx, dz) = (landed[0] - x, landed[2] - z);
            let along = (dx * (u - x) + dz * (v - z)) / length;
            let across = (dz * (u - x) - dx * (v - z)) / length;
            assert!(
                (0.0..=length).contains(&along) && across.abs() <= width / 2.,
                "strip {i}: {landed:?}"
            );
            tap(&mut g, "KeyF");
            let walker = ground(&g);
            near(walker[0], walker[1], tx, tz);
            assert_eq!(walker[6], 1.);
            assert!(((walker[3] - tx).hypot(walker[4] - tz) - 2.2).abs() < 0.05);
            tap(&mut g, "KeyE");
            let driver = ground(&g);
            near(driver[0], driver[1], walker[3], walker[4]);
            assert_eq!(driver[6], 0.);
        }
    }
}

#[test]
fn regional_flyovers_can_fast_forward_and_new_journeys_start_at_normal_time() {
    let [north, east, south, west] = BOUNDS;
    let mut g = game();
    let x = (north + south) * 0.5;
    let z = (east + west) * 0.5;
    let command = format!("cruise,{x},{z},0,4100");
    journey(&mut g, command.clone());
    tap(&mut g, "Digit6");
    g.run(500.);
    let cruise = fields::<16>(&g, "flight");
    assert_eq!(&cruise[14..], &[20., 20.]);
    assert!(z - cruise[2] > 1300.);
    journey(&mut g, command);
    let next = fields::<16>(&g, "flight");
    near(next[0], next[2], x, z);
    assert_eq!(&next[14..], &[1., 20.]);
}

#[test]
fn outside_pins_are_rejected_and_flyover_turns_inbound_before_leaving_the_map() {
    let [north, east, south, west] = BOUNDS;
    let mut g = game();
    let initial = ground(&g);
    for (x, z) in [
        (north - 1., 0.),
        (south + 1., 0.),
        (0., east - 1.),
        (0., west + 1.),
    ] {
        for mode in ["drive", "walk", "cruise"] {
            let suffix = if mode == "cruise" { ",1400" } else { "" };
            journey(&mut g, format!("{mode},{x},{z},0{suffix}"));
            assert_eq!(ground(&g), initial, "{mode} ({x},{z})");
        }
    }
    journey(&mut g, format!("fly,{},1", RUNWAYS.len()));
    assert_eq!(ground(&g), initial);
    let x = (north + south) * 0.5;
    let z = west - 1850.;
    journey(
        &mut g,
        format!("cruise,{x},{z},{},4100", std::f32::consts::PI),
    );
    let mut turned = false;
    let mut inbound = false;
    for _ in 0..55 {
        g.run(1000.);
        let p = fields::<16>(&g, "flight");
        in_bounds(p[0], p[2]);
        assert_eq!(p[9], 2., "flyover: {p:?}");
        turned |= p[10] == 1.;
        inbound |= turned && p[10] == 0. && p[2] < z;
    }
    assert!(inbound, "flyover did not return to the region");
    journey(
        &mut g,
        format!("drive,{},{},{}", START.x, START.y, location::HEADING),
    );
    assert_eq!(ground(&g), initial);
}
