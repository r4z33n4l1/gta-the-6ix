// road hazards a city deck asks for: standing water after rain and closed
// roads. the deck owns the schedule (a monsoon, a hartal, a motorcade or a
// checkpoint) and sends plain circles through the `hazards` live option, so
// the simulation stays deterministic for any given input:
//
//   f,x,z,radius,level   floodwater, level 0..1 at the centre, easing to 0 at the rim
//   b,x,z,radius          a barrier the car cannot pass (walkers can)
//
// entries are separated by ';'. a malformed list is ignored as a whole.
use exact_game::*;

pub const MAX_ZONES: usize = 48;

#[derive(Clone, Copy, Debug, Default, PartialEq, Data)]
pub struct Zone {
    pub center: Vec2,
    pub radius: f32,
    pub level: f32,
}

#[derive(Default, Data)]
pub struct Hazards {
    raw: String,
    pub floods: Vec<Zone>,
    pub barriers: Vec<Zone>,
}

fn number(part: Option<&str>) -> Option<f32> {
    part?.trim().parse::<f32>().ok().filter(|n| n.is_finite())
}

impl Hazards {
    pub fn parse(raw: &str) -> Option<Self> {
        let mut hazards = Hazards {
            raw: raw.to_owned(),
            ..Hazards::default()
        };
        if raw.is_empty() {
            return Some(hazards);
        }
        for (i, entry) in raw.split(';').enumerate() {
            if i >= MAX_ZONES {
                return None;
            }
            let mut parts = entry.split(',');
            let kind = parts.next()?.trim();
            let x = number(parts.next())?;
            let z = number(parts.next())?;
            let radius = number(parts.next())?;
            if !(0.5..=250.).contains(&radius) || x.abs() > 1e5 || z.abs() > 1e5 {
                return None;
            }
            let center = Vec2::new(x, z);
            match kind {
                "f" => {
                    let level = number(parts.next())?;
                    if !(0.0..=1.0).contains(&level) {
                        return None;
                    }
                    hazards.floods.push(Zone {
                        center,
                        radius,
                        level,
                    });
                }
                "b" => hazards.barriers.push(Zone {
                    center,
                    radius,
                    level: 1.,
                }),
                _ => return None,
            }
            if parts.next().is_some() {
                return None;
            }
        }
        Some(hazards)
    }

    // returns true when the list changed. a bad list clears every hazard, so
    // a deck bug can never leave a stale wall in the road.
    pub fn update(&mut self, raw: &str) -> bool {
        if raw == self.raw {
            return false;
        }
        *self = Hazards::parse(raw).unwrap_or_else(|| Hazards {
            raw: raw.to_owned(),
            ..Hazards::default()
        });
        true
    }

    // the deepest water at a point, 0 when dry. a smooth bowl, so speed
    // falls off as the car drives in rather than at a hard edge.
    pub fn depth(&self, p: Vec2) -> f32 {
        let mut depth: f32 = 0.;
        for zone in &self.floods {
            let d2 = p.distance_squared(zone.center);
            let r2 = zone.radius * zone.radius;
            if d2 < r2 {
                let t = 1. - d2 / r2;
                depth = depth.max(zone.level * t * (2. - t));
            }
        }
        depth
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_floods_and_barriers() {
        let h = Hazards::parse("f,10,20,30,0.6;b,-5,4,3").unwrap();
        assert_eq!(h.floods.len(), 1);
        assert_eq!(h.barriers.len(), 1);
        assert_eq!(h.floods[0].center, Vec2::new(10., 20.));
        assert_eq!(h.barriers[0].radius, 3.);
        assert!(Hazards::parse("").unwrap().floods.is_empty());
    }

    #[test]
    fn rejects_malformed_lists_whole() {
        for bad in [
            "f,1,2,3",
            "f,1,2,3,1.5",
            "b,1,2,0",
            "x,1,2,3",
            "b,1,2,3,4",
            "b,nan,2,3",
            "b,1,2,999",
            "f,1,2,3,0.5;",
        ] {
            assert!(Hazards::parse(bad).is_none(), "{bad}");
        }
        let many = vec!["b,0,0,1"; MAX_ZONES + 1].join(";");
        assert!(Hazards::parse(&many).is_none());
        let mut h = Hazards::default();
        assert!(h.update("b,0,0,4"));
        assert_eq!(h.barriers.len(), 1);
        assert!(!h.update("b,0,0,4"));
        assert!(h.update("b,0,0"));
        assert!(h.barriers.is_empty());
    }

    #[test]
    fn water_is_deepest_at_the_centre_and_dry_outside() {
        let h = Hazards::parse("f,0,0,20,0.8").unwrap();
        assert_eq!(h.depth(Vec2::ZERO), 0.8);
        let mid = h.depth(Vec2::new(10., 0.));
        assert!(mid > 0.3 && mid < 0.8, "{mid}");
        assert_eq!(h.depth(Vec2::new(20.5, 0.)), 0.);
    }
}
