// the dhaka elevated expressway and the raised hatirjheel road bridges.
// scene/dhaka/transit/collect.py writes the drivable carriageways to expressway.bin from openstreetmap; the renderer
// (deck/expressway.js) reads the same rows, so the tyres stay on the drawn deck.
// each carriageway starts on a ramp at street grade inside the district, climbs
// onto the deck and comes back down to a street. a car joins only by driving
// up its approach; driving beneath the deck never changes level.
use super::super::location::terrain;
use super::*;
use std::sync::LazyLock;

const DATA: &[u8] = include_bytes!("expressway.bin");
// the rise, in metres, below which a carriageway is still the street.
const GRADE_LEVEL: f32 = 0.3;

struct Lane {
    // x, z, rise above the ground line, half width between the barriers.
    rows: Vec<[f32; 4]>,
    spans: Vec<f32>,
    // ground at each end; the deck's datum runs straight between them.
    ends: (f32, f32),
    // the at-grade approach a car can join along.
    approach: f32,
}

fn word(at: usize) -> u32 {
    u32::from_le_bytes(DATA[at..at + 4].try_into().unwrap())
}

static LANES: LazyLock<Vec<Lane>> = LazyLock::new(|| {
    assert_eq!(&DATA[0..4], b"DXE1");
    let mut at = 8;
    (0..word(4))
        .map(|_| {
            let count = word(at) as usize;
            at += 4;
            let rows: Vec<[f32; 4]> = (0..count)
                .map(|i| std::array::from_fn(|k| f32::from_bits(word(at + 16 * i + 4 * k))))
                .collect();
            at += 16 * count;
            let mut spans = vec![0.];
            for i in 1..count {
                spans.push(spans[i - 1] + point(rows[i]).distance(point(rows[i - 1])));
            }
            let first = rows[0];
            let last = rows[count - 1];
            let rise = rows.iter().position(|r| r[2] > GRADE_LEVEL).unwrap_or(0);
            Lane {
                ends: (terrain(first[0], first[1]), terrain(last[0], last[1])),
                approach: spans[rise],
                rows,
                spans,
            }
        })
        .collect()
});

struct Surface {
    height: f32,
    rise: f32,
    grade: f32,
    side: f32,
    limit: f32,
    along: f32,
    tangent: Vec2,
}

fn point(row: [f32; 4]) -> Vec2 {
    Vec2::new(row[0], row[1])
}

// the closest segment of the carriageway. the distance along it runs past
// either end, so a car beyond the mouth reads as off the lane.
fn surface(lane: &Lane, p: Vec2) -> Surface {
    let rows = &lane.rows;
    let n = rows.len() - 1;
    let mut best = (f32::MAX, 0, 0.);
    for i in 0..n {
        let a = point(rows[i]);
        let delta = point(rows[i + 1]) - a;
        let raw = (p - a).dot(delta) / delta.length_squared();
        let t = raw.clamp(0., 1.);
        let square = (p - a - delta * t).length_squared();
        if square < best.0 {
            let t = if (i == 0 && raw < 0.) || (i == n - 1 && raw > 1.) { raw } else { t };
            best = (square, i, t);
        }
    }
    let (_, i, t) = best;
    let (a, b) = (rows[i], rows[i + 1]);
    let direction = point(b) - point(a);
    let length = direction.length();
    let tangent = direction / length;
    let along = lane.spans[i] + t * length;
    let total = lane.spans[n];
    let datum = lane.ends.0 + (lane.ends.1 - lane.ends.0) * (along / total).clamp(0., 1.);
    let s = t.clamp(0., 1.);
    let rise = a[2] + (b[2] - a[2]) * s;
    Surface {
        height: datum + rise,
        rise,
        grade: (b[2] - a[2]) / length + (lane.ends.1 - lane.ends.0) / total,
        side: (p - point(a)).dot(right(tangent)),
        limit: a[3] + (b[3] - a[3]) * s - 0.22,
        along,
        tangent,
    }
}

fn lane(highway: u8) -> Option<&'static Lane> {
    LANES.get((highway as usize).checked_sub(1)?)
}

pub(super) fn can_arrive(p: Vec2, heading: f32, highway: u8) -> bool {
    let Some(lane) = lane(highway) else {
        return false;
    };
    let deck = surface(lane, p);
    let margin = AXLE + CAR_RADIUS;
    let facing = forward(heading);
    let extent = CAR_RADIUS + AXLE * right(deck.tangent).dot(facing).abs();
    deck.along > margin
        && deck.along < lane.spans[lane.spans.len() - 1] - margin
        && facing.dot(deck.tangent) > 0.65
        && deck.side.abs() + extent <= deck.limit
}

impl Driver {
    pub(crate) fn highway_pose(&self) -> String {
        let Some(lane) = lane(self.highway) else {
            return String::new();
        };
        let deck = surface(lane, self.position);
        let pitch = math::atan2(deck.grade * self.forward().dot(deck.tangent), 1.);
        format!("{},{:.3},{:.5}", self.highway, deck.height + 0.05, pitch)
    }

    pub(super) fn on_highway(&mut self, _: Vec2, dt: f32) -> bool {
        if self.walking || !self.visit.room.is_empty() {
            self.highway = 0;
            return false;
        }
        // join along a ramp's approach, at grade, driving up it.
        if self.highway == 0 {
            for (index, lane) in LANES.iter().enumerate() {
                let reach = lane.approach + 40.;
                if self.position.distance_squared(point(lane.rows[0])) > reach * reach {
                    continue;
                }
                let deck = surface(lane, self.position);
                if deck.along > 0.
                    && deck.along < lane.approach
                    && deck.side.abs() < deck.limit - 0.3
                    && self.forward().dot(deck.tangent) > 0.65
                {
                    self.highway = (index + 1) as u8;
                    break;
                }
            }
            if self.highway == 0 {
                return false;
            }
        }
        let Some(lane) = lane(self.highway) else {
            self.highway = 0;
            return false;
        };
        let deck = surface(lane, self.position);
        let total = lane.spans[lane.spans.len() - 1];
        // past either mouth, or turned off the street end of a ramp.
        if deck.along < 0.
            || deck.along > total
            || deck.rise < GRADE_LEVEL
                && (deck.side.abs() > deck.limit + 0.3 || self.forward().dot(deck.tangent) < -0.2)
        {
            self.highway = 0;
            return false;
        }
        let normal = right(deck.tangent) * deck.side.signum();
        let extent = CAR_RADIUS + AXLE * normal.dot(self.forward()).abs();
        let penetration = deck.side.abs() + extent - deck.limit;
        if penetration > 0. {
            self.position -= penetration * normal;
            let closing = self.velocity.dot(normal).max(0.);
            self.velocity -= normal * (1.06 * closing);
            self.impact = self.impact.max(((closing - 1.) / 12.).clamp(0., 1.));
            // an oblique scrape nudges the nose parallel to the barrier.
            let side = normal.dot(self.forward());
            let heading = math::atan2(deck.tangent.x, -deck.tangent.y);
            if self.forward().dot(deck.tangent) > 0.5 && side > 0. {
                let delta = heading - self.heading;
                self.heading += math::atan2(math::sin(delta), math::cos(delta)) * 9. * dt;
            }
        }
        if self.velocity.length_squared() > 1. {
            self.velocity -= deck.tangent * (9.81 * deck.grade * dt);
        }
        true
    }
}

// the noka's rowing physics and waters: the rust twin of deck/noka-physics.js,
// whose tests pin its rules and its golden runs bit for bit.
#[cfg(test)]
#[path = "noka.rs"]
mod noka;

#[cfg(test)]
mod tests {
    use super::*;
    const DT: f32 = 1. / 60.;

    // a driver who steers for a point 14 m ahead on the carriageway.
    fn steer(car: &Driver, lane: &Lane) -> Vec2 {
        let deck = surface(lane, car.position);
        let ahead = deck.along + 14.;
        let i = lane.spans.partition_point(|&s| s < ahead).min(lane.rows.len() - 1);
        let target = point(lane.rows[i]) - car.position;
        let heading = math::atan2(target.x, -target.y);
        let delta = heading - car.heading;
        let turn = math::atan2(math::sin(delta), math::cos(delta));
        let speed = car.velocity.length();
        Vec2::new((turn * 3.).clamp(-1., 1.), if speed > 19. { 0. } else { 1. })
    }

    #[test]
    fn every_ramp_climbs_onto_the_deck_and_returns_to_a_street() {
        // three expressway carriageways, both directions of three lake bridges
        // and the one-way link road bridge.
        assert!(LANES.len() >= 10);
        for (index, lane) in LANES.iter().enumerate() {
            let start = point(lane.rows[0]);
            let tangent = (point(lane.rows[3]) - start).normalize();
            let mut car = Driver::default();
            car.position = start + tangent * 1.5;
            car.car = car.position;
            car.heading = math::atan2(tangent.x, -tangent.y);
            car.car_heading = car.heading;
            let id = (index + 1) as u8;
            let (mut peak, mut joined) = (0_f32, false);
            for _ in 0..60 * 600 {
                let axis = steer(&car, lane);
                car.step(axis, false, false, DT);
                if car.highway == 0 {
                    if joined {
                        break;
                    }
                    continue;
                }
                assert_eq!(car.highway, id);
                joined = true;
                let deck = surface(lane, car.position);
                peak = peak.max(deck.rise);
                assert!(deck.side.abs() + CAR_RADIUS < deck.limit + 0.09, "left lane {id} at {:?}", car.position);
                assert!(!car.walking);
            }
            assert!(joined, "never joined lane {id}");
            let top = lane.rows.iter().map(|r| r[2]).fold(0., f32::max);
            assert!(top > 4. && peak > top * 0.9, "lane {id} peaked at {peak} of {top}");
            assert_eq!(car.highway, 0, "stalled on lane {id} at {:?}", car.position);
            let end = point(lane.rows[lane.rows.len() - 1]);
            assert!(car.position.distance(end) < 8., "lane {id} left at {:?}", car.position);
            assert!(car.highway_pose().is_empty());
        }
    }

    #[test]
    fn the_deck_never_intercepts_a_car_below_it() {
        for lane in LANES.iter() {
            let mid = lane.rows.len() / 2;
            assert!(lane.rows[mid][2] > 3.);
            let p = point(lane.rows[mid]);
            let tangent = (point(lane.rows[mid + 1]) - p).normalize();
            let mut car = Driver::default();
            car.position = p;
            car.heading = math::atan2(tangent.x, -tangent.y);
            assert!(!car.on_highway(p, DT));
            assert_eq!(car.highway, 0);
        }
    }

    #[test]
    fn a_stopped_car_stays_on_the_deck_and_the_pose_is_raised() {
        let lane = &LANES[0];
        let mid = lane.rows.len() / 2;
        let p = point(lane.rows[mid]);
        let tangent = (point(lane.rows[mid + 1]) - p).normalize();
        let mut car = Driver::default();
        car.highway = 1;
        car.position = p;
        car.car = p;
        car.heading = math::atan2(tangent.x, -tangent.y);
        for _ in 0..120 {
            car.step(Vec2::ZERO, false, true, DT);
        }
        assert!(!car.walking);
        assert_eq!(car.highway, 1);
        let height: f32 = car.highway_pose().split(',').nth(1).unwrap().parse().unwrap();
        assert!(height > 10., "deck height {height}");
        assert!(can_arrive(p, car.heading, 1));
        assert!(!can_arrive(p, car.heading + 3.1, 1));
    }
}
