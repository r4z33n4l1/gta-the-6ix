import * as T from "./three.js";
import { place } from "./location.js";
import { randomStream } from "./surfaces.js";
import { skyName, sunlight } from "./time.js";
import { snowTracks } from "./snow-tracks.js";
import { monsoon, monsoonCity } from "./monsoon.js";

// the same volume moves past the camera in world space. each particle wraps
// behind a soft boundary so braking and looking around do not restart the storm.
function precipitation(count, uniforms) {
  const shader = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float weatherTime;
      uniform float snow;
      uniform float downpour;
      uniform float thinning;
      varying vec2 point;
      varying float opacity;
      void main() {
        vec3 seed = instanceMatrix[3].xyz;
        vec3 box = vec3(53., 28., 53.);
        float mass = fract(seed.z*12.17 + seed.y*9.1);
        float phase = weatherTime * (.7 + .5 * mass) + seed.z*42.;
        vec3 drift = vec3(1.18*weatherTime + .67*sin(phase), -.97*weatherTime*(1.+mass), .69*weatherTime + .46*cos(phase*1.18));
        // a monsoon falls faster and slants with the gusts. both terms vanish when dry.
        vec3 velocity = vec3(1.93+4.6*downpour,-14.-mass*6.-7.*downpour,.73+2.1*downpour);
        vec3 delta = mix(velocity*weatherTime, drift, snow);
        vec3 relative = mod((seed+.5)*box + delta - cameraPosition,box)-box*.5;
        float depth = length(relative);
        vec3 centre = mat3(viewMatrix) * relative;
        opacity = (1.-smoothstep(19.,26.,depth)) * smoothstep(1.4,3.7,depth)
          * (1.-smoothstep(11.,14.,abs(relative.y))) * smoothstep(.0,.32,cameraPosition.y + relative.y);
        point = position.xy*2.;
        if (snow>.5) {
          centre.xy += point * (.009+mass*.019+.00098*depth);
          opacity *= (.43+.5*mass);
        } else {
          vec2 streak = (mat3(viewMatrix) * velocity).xy;
          vec2 span = vec2(streak.y,-streak.x);
          centre.xy += streak * point.y * .009 + normalize(span + .0001)*point.x*(.007+depth*.00082)*(1.+.3*downpour);
          // a light shower hides part of a larger swarm. the full swarm is the downpour.
          opacity *= (.19+.24*mass) * (1.+.4*downpour) * step(thinning, fract(seed.x*7.31 + seed.z*3.7));
        }
        gl_Position = projectionMatrix * vec4(centre,1.);
      }
    `,
    fragmentShader: `
      varying vec2 point;
      varying float opacity;
      uniform float skyLight;
      uniform float snow;
      uniform float downpour;
      void main() {
        float mask = 1.-smoothstep(.04,1.,dot(point,point));
        vec3 frost = mix(vec3(.74,.81,.90),vec3(1.),skyLight);
        vec3 water = mix(vec3(.49,.61,.76),vec3(.77,.85,.91),skyLight);
        water = mix(water, mix(vec3(.42,.5,.52),vec3(.7,.76,.74),skyLight), .55*downpour);
        gl_FragColor = vec4(mix(water, frost, snow), mask * opacity);
      }
    `,
  });
  const swarm = new T.InstancedMesh(new T.PlaneGeometry(1, 1), shader, count);
  const random = randomStream(357),
    matrix = new T.Matrix4();
  for (let i = 0; i < count; i++) swarm.setMatrixAt(i, matrix.makeTranslation(random(), random(), random()));
  swarm.frustumCulled = false;
  swarm.renderOrder = 12;
  swarm.visible = false;
  swarm.name = "precipitation";
  return swarm;
}

// vary drift thickness at several scales instead of painting the streets white.
const grain = `
  float weatherHash(vec2 p) {
    vec3 v = fract(vec3(p.xyx) * vec3(.1031,.103,.0973));
    v += dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
  }
  float weatherNoise(vec2 p) {
    vec2 uv = fract(p);
    uv = uv*uv*(3.-2.*uv);
    vec2 base = floor(p);
    return mix(mix(weatherHash(base),weatherHash(base+vec2(1.,0.)),uv.x),
      mix(weatherHash(base+vec2(0.,1.)),weatherHash(base+vec2(1.)),uv.x),uv.y);
  }
`;

const finish = `
  if (snow>.5 || rain>.5) {
    float up = max(0.,dot(normal,viewMatrix[1].xyz));
    vec2 surface = weatherWorld.xz;
    float drift = weatherNoise(surface*.48);
    float clump = weatherNoise(surface*3.8);
    float lumps = (.64*drift+.36*clump)-.5;
    if(snow>.5) {
      float cover = smoothstep(.45,.88,up);
      float detail = clamp(dot(diffuseColor.rgb,vec3(.29,.55,.16)),0.,.6);
      float grit = weatherNoise(surface*13.)-.5;
      float level = .57 + lumps*.35 + detail*.39 + grit*.047;
      #if defined(WHEEL_SNOW) || defined(PATH_SNOW) || defined(LAWN_SNOW)
        vec2 local = (surface - trackOrigin + vec2(clump,drift)*.12-.06) / trackSpan;
        float edge = max(abs(local.x-.5),abs(local.y-.5));
        vec2 wheels = (1.-smoothstep(.28,.48,edge))*texture2D(trackMap,local).rg;
      #endif
      #ifdef TREE_SNOW
        cover = .15 + .82*smoothstep(.02,.95,up + lumps*.73);
        diffuseColor.rgb = vec3(detail)*vec3(.58,.65,.69);
        level *= .8 + .48*detail;
      #endif
      #ifdef PATH_SNOW
        cover *= clamp(.72 + .35*lumps - .39*wheels.g,.12,1.);
      #endif
      #ifdef LAWN_SNOW
        cover *= 1.-.42*wheels.g;
      #endif
      #ifdef RUNWAY_SNOW
        cover *= clamp(.13+lumps*.46,.02,.42);
      #endif
      #ifdef WHEEL_SNOW
        float tracks = max(wheels.r,wheels.g);
        if(weatherWorld.y>.09) tracks=0.;
        float compressed = smoothstep(.0,1.,tracks+clamp(tracks*4.,0.,1.)*(lumps*.39+.037+grit*.25));
        cover *= clamp(.71 + lumps*.48 + grit*.08 - compressed*.65,.04,.99);
        level *= .95 + detail*.45;
        #ifdef PAINT_SNOW
          cover *= .36;
        #endif
        roughnessFactor = mix(roughnessFactor,.29,compressed);
      #endif
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.87,.94,1.)*level,cover);
      roughnessFactor = mix(roughnessFactor,.87,cover);
      metalnessFactor *= 1.-cover;
    } else {
      float damp = smoothstep(.35,.9,up);
      #ifdef WHEEL_SNOW
        // standing water spreads across the lanes in a monsoon and the rain stirs it harder.
        float puddle = smoothstep(-.18-.3*downpour,.19-.12*downpour,lumps);
        float wave = sin(weatherTime*(5.+3.*downpour)+surface.x*35.+surface.y*28.) * (.012+.02*downpour);
        normal = normalize(mix(normal,viewMatrix[1].xyz,puddle*.79) + viewMatrix[2].xyz*wave);
        roughnessFactor = mix(roughnessFactor,mix(.31,.082,puddle),damp);
        metalnessFactor = .1+.22*puddle;
        #ifdef PAINT_SNOW
          diffuseColor.rgb *= .81;
        #else
          diffuseColor.rgb *= .64;
        #endif
      #else
        diffuseColor.rgb *= 1.-(.32+.1*downpour)*damp;
        roughnessFactor = mix(roughnessFactor,.38-.16*downpour,damp);
      #endif
    }
  }
`;

function surfaceKind(node) {
  const material = node.material;
  if (!material?.isMeshStandardMaterial) return;
  if (material.polygonOffset && ["asphalt", "white", "yellow"].includes(material.name)) return "runway";
  if (node.isInstancedMesh && material.alphaMap && material.vertexColors) return "tree";
  switch (material.name) {
    case "asphalt":
      return "road";
    case "white":
    case "yellow":
      return "paint";
    case "path":
      return "path";
    case "grass":
      return "lawn";
    case "roof":
    case "roofedge":
    case "hedge":
    case "rim":
    case "concrete":
    case "gutter":
      return "cap";
  }
}

function coat(shader, kind) {
  const flags = {
    tree: "#define TREE_SNOW",
    path: "#define PATH_SNOW",
    lawn: "#define LAWN_SNOW",
    runway: "#define RUNWAY_SNOW",
    road: "#define WHEEL_SNOW",
    paint: "#define WHEEL_SNOW\n#define PAINT_SNOW",
    cap: "",
  };
  shader.vertexShader =
    "varying vec3 weatherWorld;\n" +
    shader.vertexShader.replace(
      "#include <project_vertex>",
      `#include <project_vertex>
      vec4 weatherPosition = vec4(transformed,1.);
      #ifdef USE_INSTANCING
        weatherPosition = instanceMatrix * weatherPosition;
      #endif
      weatherWorld = (modelMatrix * weatherPosition).xyz;
    `,
    );
  shader.fragmentShader =
    `
    ${flags[kind]}
    varying vec3 weatherWorld;
    uniform float snow;
    uniform float rain;
    uniform float downpour;
    uniform float weatherTime;
    uniform vec2 trackOrigin;
    uniform float trackSpan;
    uniform sampler2D trackMap;
    ${grain}
  ` +
    shader.fragmentShader.replace(
      "#include <normal_fragment_maps>",
      "#include <normal_fragment_maps>\n" + finish,
    );
}

function cloudCover(shader) {
  shader.fragmentShader =
    "uniform float cloudCover;\nuniform float snow;\nuniform float downpour;\nuniform float flash;\n" +
    shader.fragmentShader.replace(
      "#include <tonemapping_fragment>",
      `
      if(cloudCover > 0.) {
        vec3 slate = mix(vec3(.023,.036,.064),vec3(.2,.235,.28),daylight);
        vec3 bank = mix(vec3(.068,.096,.162),vec3(.75,.82,.89),daylight);
        float layer = smoothstep(.04,.86,source.r);
        vec3 cloudsRGB = mix(slate,bank,.37*layer+.53*horizon+.1*facing);
        cloudsRGB *= 1.+.49*snow;
        cloudsRGB += twilight*vec3(.23,.095,.046)*horizon;
        // monsoon cloud is heavy and grey-green, lit from inside by lightning.
        cloudsRGB *= 1.-.34*downpour*(1.-.4*horizon);
        cloudsRGB = mix(cloudsRGB, cloudsRGB*vec3(.93,1.,.97), downpour);
        cloudsRGB += flash*vec3(.62,.66,.8)*(.45+.55*layer);
        gl_FragColor.rgb = mix(min(gl_FragColor.rgb,vec3(1.)),cloudsRGB,cloudCover);
      }
      #include <tonemapping_fragment>
    `,
    );
}

export function createWeather(scene, renderer, district) {
  const compact = renderer.domElement.clientWidth < 700;
  const tracks = snowTracks(district.roads, compact ? 512 : 768);
  const uniforms = {
    trackOrigin: { value: tracks.origin },
    trackSpan: { value: tracks.span },
    trackMap: { value: tracks.map },
    weatherTime: { value: 0 },
    snow: { value: 0 },
    rain: { value: 0 },
    cloudCover: { value: 0 },
    skyLight: { value: 1 },
    downpour: { value: 0 },
    thinning: { value: 0 },
    flash: { value: 0 },
  };
  // dhaka allocates a denser swarm for the monsoon and thins it for a shower,
  // so an ordinary shower there matches the other cities' rain.
  const seasonal = monsoonCity(place);
  const showerShare = 0.58;
  const count = (compact ? 9000 : 16500) * (seasonal ? 1 / showerShare : 1);
  const particles = precipitation(Math.round(count), uniforms);
  const lightning = randomStream(5309);
  let flash = 0,
    nextStrike = 6;
  scene.add(particles);
  const sun = scene.children.find((x) => x.isDirectionalLight);
  const ambient = scene.children.find((x) => x.isHemisphereLight);
  const saved = new Map();
  // compose with the lamp and headlight shader installed by the clock.
  function prepare(node) {
    const m = node.material;
    const kind = node.name === skyName ? "sky" : surfaceKind(node);
    if (!kind || saved.has(m)) return;
    const key = m.customProgramCacheKey() + "-" + kind;
    const { onBeforeCompile, customProgramCacheKey } = m;
    saved.set(m, { onBeforeCompile, customProgramCacheKey });
    m.customProgramCacheKey = () => key;
    m.onBeforeCompile = (shader, context) => {
      onBeforeCompile.call(m, shader, context);
      Object.assign(shader.uniforms, uniforms);
      if (kind === "sky") cloudCover(shader);
      else coat(shader, kind);
    };
    m.needsUpdate = true;
  }
  scene.traverse(prepare);
  let airports = false,
    lastHour,
    lastFlight,
    active;
  const clear = { fog: new T.Color() };
  const dayFog = new T.Color(0xc3cbd1);
  const nightFog = new T.Color(0x273449);
  const monsoonDay = new T.Color(0x8d9893);
  const monsoonNight = new T.Color(0x1c2628);
  const strikeLight = new T.Color(0xb9c3e6);
  const fogTint = new T.Color();
  function restore() {
    scene.fog.color.copy(clear.fog);
    scene.fog.density = clear.density;
    ambient.intensity = clear.ambient;
    sun.intensity = clear.sun;
    scene.environmentIntensity = clear.environment;
  }
  function update(camera, dt, kind, hour, flight, eye) {
    if (flight && !airports) {
      scene.traverse(prepare);
      airports = true;
    }
    // createTime refreshes these values only when the hour or flight mode changes.
    if (lastHour !== hour || lastFlight !== !!flight) {
      lastHour = hour;
      lastFlight = !!flight;
      clear.fog.copy(scene.fog.color);
      clear.density = scene.fog.density;
      clear.ambient = ambient.intensity;
      clear.sun = sun.intensity;
      clear.environment = scene.environmentIntensity;
      clear.day = sunlight(hour).day;
    }
    // the clock can be paused while the plane climbs or starts a new approach.
    if (flight && place.regional) clear.density = 0.00004 + 0.00014 * Math.exp(-flight.y / 480);
    else if (!flight && place.roadFog != null) clear.density = place.roadFog;
    if (active !== kind && active === "snow") tracks.reset();
    active = kind;
    const snow = kind === "snow",
      rain = kind === "rain";
    const cloudy = snow || rain || kind === "overcast";
    particles.visible = snow || rain;
    uniforms.snow.value = +snow;
    uniforms.rain.value = +rain;
    // ease into and out of a downpour over a few seconds instead of switching.
    const storm = seasonal && rain && monsoon.on ? 1 : 0;
    monsoon.level += (storm - monsoon.level) * Math.min(1, dt * 0.6);
    if (Math.abs(storm - monsoon.level) < 0.002) monsoon.level = storm;
    const downpour = seasonal && rain ? monsoon.level : 0;
    uniforms.downpour.value = downpour;
    uniforms.thinning.value = seasonal && rain ? (1 - showerShare) * (1 - downpour) : 0;
    // distant strikes every 8 to 26 seconds during a full downpour.
    flash = Math.max(0, flash - dt * 5.5);
    if (downpour > 0.8 && !flight) {
      nextStrike -= dt;
      if (nextStrike <= 0) {
        nextStrike = 8 + 18 * lightning();
        flash = 0.55 + 0.45 * lightning();
        monsoon.distance = 600 + 2400 * lightning();
        monsoon.strikes++;
      }
    } else flash = 0;
    // a strike flickers twice before it fades.
    const flicker = flash * (flash > 0.3 && flash < 0.42 ? 0.35 : 1);
    uniforms.flash.value = flicker * 0.5;
    uniforms.cloudCover.value = cloudy ? (snow || rain ? 0.98 : 0.86) : 0;
    uniforms.skyLight.value = clear.day;
    if (!cloudy) {
      restore();
      return false;
    }
    scene.fog.color.copy(nightFog).lerp(dayFog, clear.day);
    scene.fog.density = (snow ? 0.00282 : rain ? 0.00225 : 0.00155) * (flight ? 0.18 : 1);
    ambient.intensity = clear.ambient + clear.day * (snow ? 0.88 : 0.61);
    sun.intensity = clear.sun * (snow ? 0.22 : rain ? 0.27 : 0.36);
    if (downpour > 0) {
      // the far blocks dissolve into grey-green spray. lightning briefly lifts the gloom.
      const veil = (0.0019 + 0.0027 * downpour) * (flight ? 0.18 : 1);
      scene.fog.color.lerp(fogTint.copy(monsoonNight).lerp(monsoonDay, clear.day), downpour);
      scene.fog.density += (veil - scene.fog.density) * downpour;
      sun.intensity *= 1 - 0.45 * downpour;
      ambient.intensity -= clear.day * 0.22 * downpour;
      if (flicker > 0) {
        ambient.intensity += flicker * 2.4;
        scene.fog.color.lerp(strikeLight, flicker * 0.35);
      }
    }
    scene.environmentIntensity = clear.environment * (snow ? 1.28 : 0.96);
    if (particles.visible) uniforms.weatherTime.value += dt;
    if (snow) tracks.update(camera, flight ? null : eye, dt);
    return particles.visible;
  }
  function dispose() {
    if (lastHour !== undefined) restore();
    for (const [material, hooks] of saved) {
      Object.assign(material, hooks);
      material.needsUpdate = true;
    }
    scene.remove(particles);
    particles.geometry.dispose();
    particles.material.dispose();
    particles.dispose();
    tracks.map.dispose();
  }
  return { update, dispose };
}
