// the noka's physics: the rust twin of scene/dhaka/deck/noka-physics.js, step
// for step in f64 with no transcendental (sqrt and floor are exact), so both
// sides agree to the bit. the deck runs the boat; these tests pin its rules:
// rowing and poling with momentum, turning by oar, the current and the wind,
// and that the hull never leaves open water, bumps banks, streets at grade,
// piers and low decks, and passes under the raised hatirjheel decks.
// staged into logic/src beside noka_water.rs (scene/editions/game.mjs).
#![allow(dead_code)]

pub struct Area {
    pub id: &'static str,
    pub river: bool,
    pub ring: &'static [[f64; 2]],
}
pub struct Bridge {
    pub id: &'static str,
    pub width: f64,
    pub step: f64,
    pub line: &'static [[f64; 2]],
    pub profile: &'static [f64],
}
pub struct Wall {
    pub a: [f64; 2],
    pub b: [f64; 2],
    pub half: f64,
}
pub struct Pier {
    pub x: f64,
    pub z: f64,
    pub r: f64,
}
pub struct Ghat {
    pub id: &'static str,
    pub berth: [f64; 2],
    pub heading: [f64; 2],
}

include!("noka_water.rs");

pub const DT: f64 = 1. / 60.;
pub const WATER: f64 = -0.12;
pub const LENGTH: f64 = 9.2;
pub const BEAM: f64 = 1.7;
pub const HEADROOM: f64 = 0.15;
pub const MASS: f64 = 420.;
pub const INERTIA: f64 = (MASS * LENGTH * LENGTH) / 14.;
pub const POLE_DEPTH: f64 = 3.2;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Variant {
    Oars,
    Chhoi,
    Pole,
    Motor,
}
pub struct Spec {
    pub height: f64,
    pub force: f64,
    pub period: f64,
    pub arm: f64,
    pub windage: f64,
}
pub fn spec(v: Variant) -> Spec {
    match v {
        Variant::Oars => Spec { height: 1.45, force: 300., period: 1.5, arm: 0.8, windage: 1.1 },
        Variant::Chhoi => Spec { height: 1.85, force: 300., period: 1.5, arm: 0.8, windage: 2.2 },
        Variant::Pole => Spec { height: 1.5, force: 640., period: 2.2, arm: 0.7, windage: 1.2 },
        Variant::Motor => Spec { height: 1.45, force: 1100., period: 1., arm: 0., windage: 1.2 },
    }
}

pub const HULL: [[f64; 2]; 8] = [
    [LENGTH / 2., 0.],
    [-LENGTH / 2., 0.],
    [0., BEAM / 2.],
    [0., -BEAM / 2.],
    [LENGTH / 4., BEAM * 0.4],
    [LENGTH / 4., -BEAM * 0.4],
    [-LENGTH / 4., BEAM * 0.4],
    [-LENGTH / 4., -BEAM * 0.4],
];

fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    if x < lo {
        lo
    } else if x > hi {
        hi
    } else {
        x
    }
}

pub fn in_ring(ring: &[[f64; 2]], x: f64, z: f64) -> bool {
    let mut hit = false;
    let mut j = ring.len() - 1;
    for i in 0..ring.len() {
        let (xi, zi, xj, zj) = (ring[i][0], ring[i][1], ring[j][0], ring[j][1]);
        if (zi > z) != (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi {
            hit = !hit;
        }
        j = i;
    }
    hit
}

pub fn segment_distance(ax: f64, az: f64, bx: f64, bz: f64, x: f64, z: f64) -> f64 {
    let (dx, dz) = (bx - ax, bz - az);
    let l2 = dx * dx + dz * dz;
    let t = if l2 > 0. { clamp(((x - ax) * dx + (z - az) * dz) / l2, 0., 1.) } else { 0. };
    let (ex, ez) = (x - (ax + dx * t), z - (az + dz * t));
    (ex * ex + ez * ez).sqrt()
}

type Box2 = [f64; 4];
fn bounds(points: &[[f64; 2]], grow: f64) -> Box2 {
    let mut b = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    for p in points {
        if p[0] < b[0] {
            b[0] = p[0];
        }
        if p[0] > b[2] {
            b[2] = p[0];
        }
        if p[1] < b[1] {
            b[1] = p[1];
        }
        if p[1] > b[3] {
            b[3] = p[1];
        }
    }
    [b[0] - grow, b[1] - grow, b[2] + grow, b[3] + grow]
}
fn within(b: &Box2, x: f64, z: f64) -> bool {
    x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Hit {
    Bank,
    Wall,
    Pier,
    Bridge,
}

pub struct Waters {
    areas: Vec<Box2>,
    bridges: Vec<Box2>,
    walls: Vec<Box2>,
}

impl Waters {
    pub fn new() -> Self {
        Waters {
            areas: AREAS.iter().map(|a| bounds(a.ring, 0.)).collect(),
            bridges: BRIDGES.iter().map(|b| bounds(b.line, b.width / 2. + 1.)).collect(),
            walls: WALLS.iter().map(|w| bounds(&[w.a, w.b], w.half)).collect(),
        }
    }
    pub fn area_at(&self, x: f64, z: f64) -> Option<usize> {
        (0..AREAS.len()).find(|&k| within(&self.areas[k], x, z) && in_ring(AREAS[k].ring, x, z))
    }
    pub fn shore(&self, k: usize, x: f64, z: f64) -> f64 {
        let ring = AREAS[k].ring;
        let mut best = f64::INFINITY;
        let mut j = ring.len() - 1;
        for i in 0..ring.len() {
            let d = segment_distance(ring[j][0], ring[j][1], ring[i][0], ring[i][1], x, z);
            if d < best {
                best = d;
            }
            j = i;
        }
        best
    }
    pub fn soffit(&self, b: &Bridge, x: f64, z: f64) -> Option<f64> {
        let (mut walked, mut best_off, mut best_d) = (0., f64::INFINITY, 0.);
        for i in 0..b.line.len() - 1 {
            let (ax, az, bx, bz) = (b.line[i][0], b.line[i][1], b.line[i + 1][0], b.line[i + 1][1]);
            let (dx, dz) = (bx - ax, bz - az);
            let l = (dx * dx + dz * dz).sqrt();
            if l < 0.05 {
                continue;
            }
            let t = clamp(((x - ax) * dx + (z - az) * dz) / (l * l), 0., 1.);
            let (ex, ez) = (x - ax - dx * t, z - az - dz * t);
            let off = (ex * ex + ez * ez).sqrt();
            if off < best_off {
                best_off = off;
                best_d = walked + l * t;
            }
            walked += l;
        }
        if best_off > b.width / 2. + 0.8 {
            return None;
        }
        let f = best_d / b.step;
        let i = (b.profile.len() - 2).min(f.floor() as usize);
        let u = clamp(f - i as f64, 0., 1.);
        Some(b.profile[i] + (b.profile[i + 1] - b.profile[i]) * u)
    }
    pub fn obstacle(&self, x: f64, z: f64, clear: f64) -> Option<Hit> {
        if self.area_at(x, z).is_none() {
            return Some(Hit::Bank);
        }
        for (w, b) in WALLS.iter().zip(&self.walls) {
            if within(b, x, z) && segment_distance(w.a[0], w.a[1], w.b[0], w.b[1], x, z) < w.half {
                return Some(Hit::Wall);
            }
        }
        for p in PIERS {
            let (dx, dz) = (x - p.x, z - p.z);
            if dx * dx + dz * dz < p.r * p.r {
                return Some(Hit::Pier);
            }
        }
        for (bridge, b) in BRIDGES.iter().zip(&self.bridges) {
            if !within(b, x, z) {
                continue;
            }
            if let Some(s) = self.soffit(bridge, x, z) {
                if s < clear {
                    return Some(Hit::Bridge);
                }
            }
        }
        None
    }
    pub fn under(&self, x: f64, z: f64) -> Option<&'static str> {
        BRIDGES
            .iter()
            .zip(&self.bridges)
            .find(|(bridge, b)| within(b, x, z) && self.soffit(bridge, x, z).is_some())
            .map(|(bridge, _)| bridge.id)
    }
    pub fn flow(&self, x: f64, z: f64) -> [f64; 2] {
        match self.area_at(x, z) {
            Some(k) if AREAS[k].river => {}
            _ => return [0., 0.],
        }
        let (mut best, mut fx, mut fz) = (f64::INFINITY, 0., 0.);
        for i in 1..FLOW.len() {
            let d = segment_distance(FLOW[i - 1][0], FLOW[i - 1][1], FLOW[i][0], FLOW[i][1], x, z);
            if d < best {
                best = d;
                let (dx, dz) = (FLOW[i][0] - FLOW[i - 1][0], FLOW[i][1] - FLOW[i - 1][1]);
                let mut l = (dx * dx + dz * dz).sqrt();
                if l == 0. {
                    l = 1.;
                }
                fx = dx / l;
                fz = dz / l;
            }
        }
        [fx * FLOW_SPEED, fz * FLOW_SPEED]
    }
    pub fn depth(&self, x: f64, z: f64) -> f64 {
        let Some(k) = self.area_at(x, z) else { return 0. };
        let d = self.shore(k, x, z);
        if AREAS[k].river {
            (0.5 + 0.12 * d).min(9.)
        } else {
            (0.25 + 0.09 * d).min(3.2)
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Noka {
    pub x: f64,
    pub z: f64,
    pub hx: f64,
    pub hz: f64,
    pub vx: f64,
    pub vz: f64,
    pub r: f64,
    pub phase: f64,
    pub t: f64,
    pub impact: f64,
    pub hit: Option<Hit>,
}

impl Noka {
    pub fn new(x: f64, z: f64, hx: f64, hz: f64) -> Self {
        let mut l = (hx * hx + hz * hz).sqrt();
        if l == 0. {
            l = 1.;
        }
        Noka { x, z, hx: hx / l, hz: hz / l, vx: 0., vz: 0., r: 0., phase: 0., t: 0., impact: 0., hit: None }
    }
    pub fn speed(&self) -> f64 {
        (self.vx * self.vx + self.vz * self.vz).sqrt()
    }
}

pub struct Input {
    pub forward: f64,
    pub turn: f64,
}
pub struct Env {
    pub flow: [f64; 2],
    pub wind: [f64; 2],
    pub depth: f64,
}

pub struct Hull {
    pub hit: Hit,
    pub x: f64,
    pub z: f64,
}

pub fn hull_blocked(w: &Waters, x: f64, z: f64, hx: f64, hz: f64, clear: f64) -> Option<Hull> {
    let (sx, sz) = (-hz, hx);
    for [a, c] in HULL {
        let (px, pz) = (x + hx * a + sx * c, z + hz * a + sz * c);
        if let Some(hit) = w.obstacle(px, pz, clear) {
            return Some(Hull { hit, x: px, z: pz });
        }
    }
    None
}

struct Push {
    thrust: f64,
    moment: f64,
    rudder: f64,
    working: bool,
}

fn propulsion(variant: Variant, input: &Input, phase: f64, depth: f64) -> Push {
    let v = spec(variant);
    let forward = clamp(input.forward, -1., 1.);
    let turn = clamp(input.turn, -1., 1.);
    if variant == Variant::Motor {
        let thrust = v.force * (if forward < 0. { forward * 0.5 } else { forward });
        return Push { thrust, moment: 0., rudder: turn, working: forward != 0. };
    }
    let port = clamp(forward + turn, -1., 1.);
    let starboard = clamp(forward - turn, -1., 1.);
    let working = port != 0. || starboard != 0.;
    let pulse = 1. - (2. * phase - 1.).abs();
    let grip = if variant == Variant::Pole { clamp((POLE_DEPTH - depth) / 1.5, 0., 1.) } else { 1. };
    let f = v.force * pulse * grip;
    Push { thrust: (port + starboard) * f, moment: (port - starboard) * f * v.arm, rudder: 0., working }
}

pub fn step(s: &mut Noka, variant: Variant, input: &Input, env: &Env, w: &Waters) {
    let dt = DT;
    let v = spec(variant);
    let clear = WATER + v.height + HEADROOM;
    let (hx, hz) = (s.hx, s.hz);
    let (sx, sz) = (-hz, hx);
    let p = propulsion(variant, input, s.phase, env.depth);
    if p.working {
        s.phase += dt / v.period;
        s.phase -= s.phase.floor();
    }
    let (rx, rz) = (s.vx - env.flow[0], s.vz - env.flow[1]);
    let u = rx * hx + rz * hz;
    let wv = rx * sx + rz * sz;
    let mut fu = p.thrust - (40. * u + 50. * u * u.abs());
    let mut fw = -(420. * wv + 300. * wv * wv.abs());
    let (ax, az) = (env.wind[0] - s.vx, env.wind[1] - s.vz);
    let air = (ax * ax + az * az).sqrt() * v.windage;
    fu += air * (ax * hx + az * hz);
    fw += air * (ax * sx + az * sz);
    let moment = p.moment + p.rudder * (240. * u.abs() + 60.);
    let n = moment - (1800. * s.r + 1200. * s.r * s.r.abs());
    s.vx += ((hx * fu + sx * fw) / MASS) * dt;
    s.vz += ((hz * fu + sz * fw) / MASS) * dt;
    s.r += (n / INERTIA) * dt;
    let (mut nx, mut nz) = (hx + sx * s.r * dt, hz + sz * s.r * dt);
    let l = (nx * nx + nz * nz).sqrt();
    nx /= l;
    nz /= l;
    let (x1, z1) = (s.x + s.vx * dt, s.z + s.vz * dt);
    s.t += dt;
    s.impact = 0.;
    s.hit = None;
    let Some(block) = hull_blocked(w, x1, z1, nx, nz, clear) else {
        s.x = x1;
        s.z = z1;
        s.hx = nx;
        s.hz = nz;
        return;
    };
    s.hit = Some(block.hit);
    let (mut cx, mut cz) = (s.x - block.x, s.z - block.z);
    let mut cl = (cx * cx + cz * cz).sqrt();
    if cl == 0. {
        cl = 1.;
    }
    cx /= cl;
    cz /= cl;
    let into = s.vx * cx + s.vz * cz;
    if into < 0. {
        s.vx -= cx * into * 1.3;
        s.vz -= cz * into * 1.3;
        s.impact = -into;
    }
    s.vx *= 0.85;
    s.vz *= 0.85;
    if hull_blocked(w, s.x, s.z, nx, nz, clear).is_none() {
        s.hx = nx;
        s.hz = nz;
    } else {
        s.r *= -0.3;
    }
    let (x2, z2) = (s.x + s.vx * dt, s.z + s.vz * dt);
    if hull_blocked(w, x2, z2, s.hx, s.hz, clear).is_none() {
        s.x = x2;
        s.z = z2;
    } else {
        s.vx *= 0.5;
        s.vz *= 0.5;
    }
}

// the golden runs: each scenario's state after its steps, as deck/noka-physics.js
// computes it. noka.test.mjs runs the same scenarios and checks these numbers.
// GOLDEN BEGIN
pub const GOLDEN: &[(&str, [f64; 7])] = &[
    ("row", [925.0508118339671, 126.8295585098471, 0.07117279829862684, 0.9974640007450608, 0.30154478385514094, -0.1216304407265939, -0.008866218055438538]),
    ("spin", [1362.763198520074, -542.1938833989958, 0.7323352805388004, -0.6809442244987153, 0.010268868316035809, -0.009055849806617982, 0.002831890045043784]),
    ("bank", [2841.248950299141, 1475.6193680577449, 0.5423272936667245, 0.8401673086618681, -0.00451241613028163, -0.007484699772967959, 0.000389956492020543]),
    ("pole", [-588.3763581799252, 299.8428132894458, -0.905072701161444, -0.42525687015300234, -2.443989622313144, -1.0771101636845595, 0.020799480927628223]),
    ("drift", [8535.21389311183, 708.9791178901174, -0.5479200925982002, 0.8365306761423515, 0.2158471116637563, -0.39088505801565315, 0.0]),
];
// GOLDEN END

// a scripted run, the same in noka.test.mjs: from a ghat, with an input per
// step, the env from the waters and a steady breeze.
pub fn scenario(name: &str) -> Noka {
    let w = Waters::new();
    let ghat = |id: &str| GHATS.iter().find(|g| g.id == id).unwrap();
    let (start, variant, steps): (&Ghat, Variant, usize) = match name {
        "row" => (ghat("plaza"), Variant::Oars, 1200),
        "spin" => (ghat("rampura"), Variant::Oars, 600),
        "bank" => (ghat("fdc"), Variant::Motor, 1800),
        "pole" => (ghat("banani"), Variant::Pole, 1200),
        "drift" => (ghat("sadarghat"), Variant::Chhoi, 1800),
        _ => panic!("no scenario {name}"),
    };
    // the drift starts out in the stream, on the launches' fairway.
    let at = if name == "drift" { FLOW[6] } else { start.berth };
    let mut s = Noka::new(at[0], at[1], start.heading[0], start.heading[1]);
    for i in 0..steps {
        let input = match name {
            "row" => Input { forward: 1., turn: -0.15 },
            "spin" => Input { forward: 0., turn: if i < 300 { 1. } else { 0. } },
            "bank" => Input { forward: 1., turn: 0.4 },
            "pole" => Input { forward: 1., turn: 0.2 },
            _ => Input { forward: 0., turn: 0. },
        };
        let env = Env { flow: w.flow(s.x, s.z), wind: [0.8, -0.5], depth: w.depth(s.x, s.z) };
        step(&mut s, variant, &input, &env, &w);
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn afloat(w: &Waters, s: &Noka, v: Variant) -> bool {
        hull_blocked(w, s.x, s.z, s.hx, s.hz, WATER + spec(v).height + HEADROOM).is_none()
    }
    fn ghat(id: &str) -> &'static Ghat {
        GHATS.iter().find(|g| g.id == id).unwrap()
    }
    fn calm() -> Env {
        Env { flow: [0., 0.], wind: [0., 0.], depth: 2. }
    }

    #[test]
    fn every_ghat_berths_a_noka_afloat_on_its_water() {
        let w = Waters::new();
        assert_eq!(GHATS.len(), 6);
        for g in GHATS {
            let s = Noka::new(g.berth[0], g.berth[1], g.heading[0], g.heading[1]);
            for v in [Variant::Oars, Variant::Chhoi, Variant::Pole, Variant::Motor] {
                assert!(afloat(&w, &s, v), "{} is not afloat", g.id);
            }
        }
        // banani lake is a water of its own, and the buriganga a river.
        assert_eq!(AREAS[w.area_at(ghat("banani").berth[0], ghat("banani").berth[1]).unwrap()].id, "Banani Lake");
        assert!(AREAS[w.area_at(ghat("sadarghat").berth[0], ghat("sadarghat").berth[1]).unwrap()].river);
    }

    #[test]
    fn rowing_builds_speed_and_the_boat_coasts_when_the_oars_rest() {
        let w = Waters::new();
        let g = ghat("plaza");
        let mut s = Noka::new(g.berth[0], g.berth[1], g.heading[0], g.heading[1]);
        let mut top: f64 = 0.;
        for _ in 0..60 * 12 {
            step(&mut s, Variant::Oars, &Input { forward: 1., turn: 0. }, &calm(), &w);
            top = top.max(s.speed());
        }
        // a pair of oars drives a loaded noka at about 7 km/h.
        assert!(top > 1.6 && top < 2.6, "top speed {top}");
        let (x, z) = (s.x, s.z);
        let before = s.speed();
        for _ in 0..60 * 5 {
            step(&mut s, Variant::Oars, &Input { forward: 0., turn: 0. }, &calm(), &w);
        }
        let glide = ((s.x - x) * (s.x - x) + (s.z - z) * (s.z - z)).sqrt();
        assert!(glide > 3. && s.speed() < before * 0.6, "glided {glide} m, speed {}", s.speed());
        // the engine is quicker; poling in deep water barely moves.
        // out in the open lake, pointing up the channel toward the decks.
        let mut m = Noka::new(934.9, 16.7, -80., -96.);
        for _ in 0..60 * 10 {
            step(&mut m, Variant::Motor, &Input { forward: 1., turn: 0. }, &calm(), &w);
        }
        assert!(m.speed() > 3.6, "motor {}", m.speed());
        let mut p = Noka::new(g.berth[0], g.berth[1], g.heading[0], g.heading[1]);
        for _ in 0..60 * 10 {
            step(&mut p, Variant::Pole, &Input { forward: 1., turn: 0. }, &Env { depth: 4., ..calm() }, &w);
        }
        assert!(p.speed() < 0.05, "a pole found no bottom yet moved {}", p.speed());
    }

    #[test]
    fn one_oar_turns_the_boat_and_backing_water_spins_it() {
        let w = Waters::new();
        let g = ghat("rampura");
        let mut s = Noka::new(g.berth[0], g.berth[1], g.heading[0], g.heading[1]);
        for _ in 0..60 * 4 {
            step(&mut s, Variant::Oars, &Input { forward: 0., turn: 1. }, &calm(), &w);
        }
        // turning to starboard: the heading swings toward (-hz, hx).
        let side = s.hx * -g.heading[1] + s.hz * g.heading[0];
        assert!(side > 0.3, "turned {side}");
        assert!(s.speed() < 0.4, "spun in place at {}", s.speed());
    }

    #[test]
    fn the_buriganga_carries_a_drifting_boat_downstream_and_the_lakes_do_not() {
        let w = Waters::new();
        let start = FLOW[6];
        let flow = w.flow(start[0], start[1]);
        assert!((flow[0] * flow[0] + flow[1] * flow[1]).sqrt() > 0.4);
        let s = scenario("drift");
        let moved = (s.x - start[0]) * flow[0] + (s.z - start[1]) * flow[1];
        assert!(moved > 4., "drifted {moved}");
        let p = ghat("plaza");
        assert_eq!(w.flow(p.berth[0], p.berth[1]), [0., 0.]);
    }

    #[test]
    fn full_ahead_into_any_bank_never_leaves_the_water() {
        let w = Waters::new();
        for g in GHATS {
            for k in 0..16 {
                // sixteen headings: hx, hz on a circle without trigonometry.
                let dirs: [[f64; 2]; 4] = [[1., 0.], [0., 1.], [-1., 0.], [0., -1.]];
                let a = dirs[k % 4];
                let b = dirs[(k + 1) % 4];
                let f = (k / 4) as f64 / 4.;
                let (hx, hz) = (a[0] * (1. - f) + b[0] * f, a[1] * (1. - f) + b[1] * f);
                let mut s = Noka::new(g.berth[0], g.berth[1], hx, hz);
                if !afloat(&w, &s, Variant::Motor) {
                    continue;
                }
                let mut bumps = 0;
                for i in 0..60 * 40 {
                    let turn = if i % 600 < 300 { 0.3 } else { -0.3 };
                    let env = Env { flow: w.flow(s.x, s.z), wind: [2., 1.], depth: w.depth(s.x, s.z) };
                    step(&mut s, Variant::Motor, &Input { forward: 1., turn }, &env, &w);
                    assert!(afloat(&w, &s, Variant::Motor), "{} left the water at {}, {}", g.id, s.x, s.z);
                    if s.hit.is_some() {
                        bumps += 1;
                    }
                }
                let _ = bumps;
            }
        }
    }

    #[test]
    fn the_raised_decks_let_a_noka_pass_and_the_low_ones_stop_it() {
        let w = Waters::new();
        let deck = |id: &str| BRIDGES.iter().find(|b| b.id == id).unwrap();
        let mid = |b: &Bridge| {
            let n = b.line.len();
            let (a, c) = (b.line[n / 2 - 1 + n % 2], b.line[n / 2]);
            [(a[0] + c[0]) / 2., (a[1] + c[1]) / 2.]
        };
        for id in ["hatirjheel-link-road", "hatirjheel-plaza-road", "hatirjheel-gulshan-link", "hatirjheel-modhubag"] {
            let b = deck(id);
            let [x, z] = mid(b);
            let s = w.soffit(b, x, z).unwrap();
            assert!(s > WATER + spec(Variant::Chhoi).height + HEADROOM, "{id} soffit {s}");
            // where the deck meets the bank it is too low for any noka.
            let end = b.line[0];
            if let Some(low) = w.soffit(b, end[0], end[1]) {
                assert!(low < WATER + spec(Variant::Oars).height + HEADROOM);
            }
        }
        for id in ["hatirjheel-west", "hatirjheel-rampura"] {
            let b = deck(id);
            let [x, z] = mid(b);
            if w.area_at(x, z).is_some() {
                assert_eq!(w.obstacle(x, z, WATER + 1.), Some(Hit::Bridge), "{id} is at grade");
            }
        }
        // row the plaza ghat's boat north under the link road and plaza road decks.
        let g = ghat("plaza");
        let mut s = Noka::new(g.berth[0], g.berth[1], g.heading[0], g.heading[1]);
        let mut passed = std::collections::BTreeSet::new();
        // the majhi's course (planCourse in noka-physics.js) toward gulshan lake.
        let course: [[f64; 2]; 6] = [[930.9, 72.7], [934.9, 52.7], [934.9, 16.7], [854.9, -79.3], [810.9, -87.3], [700., -119.5]];
        let mut next = 0;
        for _ in 0..60 * 600 {
            let [tx, tz] = course[next];
            let (dx, dz) = (tx - s.x, tz - s.z);
            if (dx * dx + dz * dz).sqrt() < 12. {
                next += 1;
                if next == course.len() {
                    break;
                }
                continue;
            }
            let cross = s.hx * dz - s.hz * dx;
            let dot = s.hx * dx + s.hz * dz;
            let turn = clamp(if dot < 0. { cross.signum() } else { cross / (dx * dx + dz * dz).sqrt() * 2.2 }, -1., 1.);
            step(&mut s, Variant::Chhoi, &Input { forward: 1., turn }, &calm(), &w);
            assert!(afloat(&w, &s, Variant::Chhoi));
            if let Some(id) = w.under(s.x, s.z) {
                passed.insert(id);
            }
        }
        assert_eq!(next, course.len(), "stuck at {}, {} before {:?}", s.x, s.z, course[next.min(course.len() - 1)]);
        assert!(passed.contains("hatirjheel-link-road") && passed.contains("hatirjheel-plaza-road"), "{passed:?}");
    }

    #[test]
    fn piers_stand_in_open_water_clear_of_the_taxi_fairway() {
        let w = Waters::new();
        assert!(PIERS.len() >= 8);
        for p in PIERS {
            assert!(w.area_at(p.x, p.z).is_some());
            assert_eq!(w.obstacle(p.x, p.z, -10.), Some(Hit::Pier));
            assert!(w.under(p.x, p.z).is_some(), "a pier at {}, {} holds up no deck", p.x, p.z);
        }
    }

    #[test]
    fn the_same_steps_give_the_same_boat_bit_for_bit() {
        for (name, want) in GOLDEN {
            let s = scenario(name);
            let got = [s.x, s.z, s.hx, s.hz, s.vx, s.vz, s.r];
            assert_eq!(got, *want, "scenario {name}");
            assert_eq!(s, scenario(name));
        }
        assert_eq!(GOLDEN.len(), 5);
    }
}
