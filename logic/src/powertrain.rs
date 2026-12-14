use super::*;

#[derive(Default, Data)]
pub(super) struct Powertrain {
    selection: String,
    contact: String,
    pub(super) damage: f32,
}

pub(super) struct Tune {
    pub torque: f32,
    pub gearing: f32,
    pub brakes: f32,
    pub grip: f32,
    pub response: f32,
    pub mass: f32,
    pub shift_time: f32,
    // how much standing water slows the vehicle: tall wheels and light
    // frames wade, low cars push a bow wave.
    pub wade: f32,
}

impl Powertrain {
    pub fn tune(&self) -> Tune {
        match self.selection.split(',').next() {
            Some("track") => Tune {
                torque: 1.39,
                gearing: 1.24,
                brakes: 1.16,
                grip: 1.14,
                response: 1.11,
                mass: 0.89,
                shift_time: 0.075,
                wade: 1.25,
            },
            Some("gt") => Tune {
                torque: 1.24,
                gearing: 1.14,
                brakes: 1.09,
                grip: 1.07,
                response: 1.06,
                mass: 0.93,
                shift_time: 0.10,
                wade: 1.2,
            },
            Some("trail") => Tune {
                torque: 0.87,
                gearing: 0.92,
                brakes: 0.91,
                grip: 0.94,
                response: 0.87,
                mass: 1.29,
                shift_time: 0.18,
                wade: 0.7,
            },
            // a three-wheeled cng auto rickshaw: a small engine, a low top
            // speed, a tight turning circle and a light, tippy frame.
            Some("cng") => Tune {
                torque: 0.52,
                gearing: 0.36,
                brakes: 0.74,
                grip: 0.84,
                response: 1.22,
                mass: 0.52,
                shift_time: 0.22,
                wade: 0.9,
            },
            // a pedal rickshaw: legs for an engine, walking-pace brakes and
            // a top speed around 22 km/h. tall wheels wade through floods.
            Some("rickshaw") => Tune {
                torque: 0.24,
                gearing: 0.115,
                brakes: 0.55,
                grip: 0.8,
                response: 1.3,
                mass: 0.38,
                shift_time: 0.3,
                wade: 0.15,
            },
            _ => Tune {
                torque: 1.,
                gearing: 1.,
                brakes: 1.,
                grip: 1.,
                response: 1.,
                mass: 1.,
                shift_time: 0.13,
                wade: 1.,
            },
        }
    }
}

impl Driver {
    pub(crate) fn configure(&mut self, selection: &str) -> bool {
        if self.motor.selection == selection
            || self.velocity.length_squared() > 0.25
            || self.walking
        {
            return false;
        }
        self.motor.selection = selection.to_owned();
        self.motor.damage = 0.;
        true
    }

    // the renderer owns city traffic. accept one nearby contact per event,
    // using our current velocity rather than trusting a requested speed.
    pub(crate) fn traffic_contact(&mut self, event: &str) -> bool {
        if event == self.motor.contact {
            return false;
        }
        self.motor.contact = event.to_owned();
        if self.walking || self.highway != 0 || !self.visit.room.is_empty() {
            return false;
        }
        let mut parts = event.split(',');
        let mut values = [0.; 7];
        for value in &mut values {
            let Some(n) = parts
                .next()
                .and_then(|s| s.parse::<f32>().ok())
                .filter(|n| n.is_finite())
            else {
                return false;
            };
            *value = n;
        }
        let [_, x, z, nx, nz, vx, vz] = values;
        let normal = Vec2::new(nx, nz);
        let other = Vec2::new(vx, vz);
        if parts.next().is_some()
            || self.position.distance_squared(Vec2::new(x, z)) > 7. * 7.
            || !(0.99..=1.01).contains(&normal.length_squared())
            || other.length_squared() > 32. * 32.
        {
            return false;
        }
        let closing = (self.velocity - other).dot(normal);
        if closing <= 0.2 {
            return false;
        }
        let impulse = (1.12 * closing / (1. + self.motor.tune().mass)).min(40.);
        self.velocity -= normal * impulse;
        let arm = right(Vec2::new(x, z) - self.position).dot(normal);
        self.yaw_rate = (self.yaw_rate - arm * impulse * 0.08).clamp(-2., 2.);
        self.impact = self.impact.max((impulse / 12.).min(1.));
        true
    }
}
