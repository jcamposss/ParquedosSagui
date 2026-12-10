import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// Céu físico, sol/lua, neblina, ciclo dia-noite e chuva.
export class Atmosphere {
  constructor(renderer, scene) {
    this.renderer = renderer; this.scene = scene;
    this.time = 9.5;           // horas
    this.rain = 0; this.rainTarget = 0;
    this.sky = new Sky();
    this.sky.scale.setScalar(20000);
    scene.add(this.sky);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 2.6; u.rayleigh.value = 1.4; u.mieCoefficient.value = 0.0016; u.mieDirectionalG.value = 0.9;
    // disco solar com brilho fisicamente plausível para a câmera (sem estourar a tela)
    for (const sk of [this.sky]) sk.material.fragmentShader = sk.material.fragmentShader.replace('( 760.0 * sundisc )', '( 26.0 * sundisc )');

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const c = this.sun.shadow.camera;
    c.left = -70; c.right = 70; c.top = 70; c.bottom = -70; c.near = 1; c.far = 400;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04; this.sun.shadow.radius = 2.5; this.sun.shadow.blurSamples = 12;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a5a3a, 0.6);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xbfd0dc, 0.0016);

    // ambiente refletido (IBL) gerado a partir do céu
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky(); this.envSky.scale.setScalar(1000);
    this.envScene.add(this.envSky);
    if (this.envSky.material.uniforms.showSunDisc) this.envSky.material.uniforms.showSunDisc.value = 0;
    this.lastEnvT = -99; this.envRT = null;
    this.sunDir = new THREE.Vector3();
    this.night = 0;

    this.buildRain();
    this.buildStars();
    this.buildClouds();
    this.update(0, new THREE.Vector3(), true);
  }

  buildRain() {
    const N = 9000;
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(N * 2 * 3), s = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 60 - 30, y = Math.random() * 30, z = Math.random() * 60 - 30;
      p.set([x, y, z, x, y, z], i * 6); s[i * 2] = 0; s[i * 2 + 1] = 1;
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(s, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uA: { value: 0 } },
      vertexShader: `attribute float aEnd; uniform float uT; uniform vec3 uCam; varying float vA;
        void main(){
          vec3 p = position;
          p.y = mod(p.y - uT * 14.0, 30.0) - 8.0 + aEnd * 0.55;
          p.x = mod(p.x - uCam.x + 30.0, 60.0) - 30.0 + uCam.x + aEnd * 0.05;
          p.z = mod(p.z - uCam.z + 30.0, 60.0) - 30.0 + uCam.z;
          p.y += uCam.y;
          vA = aEnd;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform float uA; varying float vA; void main(){ gl_FragColor = vec4(0.75,0.8,0.88, uA * (0.15 + 0.3 * vA)); }`,
    });
    this.rainMesh = new THREE.LineSegments(g, m);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.scene.add(this.rainMesh);
  }

  buildStars() {
    const N = 2500, p = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const u = Math.random(), v = Math.random() * 0.95;
      const th = u * Math.PI * 2, ph = Math.acos(1 - v);
      p.set([Math.sin(ph) * Math.cos(th) * 9000, Math.cos(ph) * 9000, Math.sin(ph) * Math.sin(th) * 9000], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.frustumCulled = false;
    this.stars.material.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>\ngl_Position.z = gl_Position.w;'); };
    this.stars.renderOrder = 0;
    this.scene.add(this.stars);
    // véu noturno: azul profundo sobre o céu físico (que fica preto sem sol)
    this.nightDome = new THREE.Mesh(new THREE.SphereGeometry(9500, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
      uniforms: { uA: { value: 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
      fragmentShader: 'uniform float uA; varying vec3 vP; void main(){ float h = max(vP.y, 0.0); vec3 c = mix(vec3(0.09,0.13,0.22), vec3(0.015,0.03,0.08), pow(h, 0.5)); gl_FragColor = vec4(c, uA); }',
    }));
    this.nightDome.frustumCulled = false; this.nightDome.renderOrder = -1;
    this.scene.add(this.nightDome);
  }

  buildClouds() {
    this.cloudU = { uT: { value: 0 }, uSun: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uCover: { value: 0.45 }, uNight: { value: 0 }, uDark: { value: 0 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.cloudU, transparent: true, depthWrite: false, side: THREE.BackSide, fog: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
      fragmentShader: `uniform float uT, uCover, uNight, uDark; uniform vec3 uSun; uniform vec3 uSunCol; varying vec3 vD;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<6;i++){ s+=a*n(p); p=p*2.02+vec2(1.7,9.2); a*=0.5; } return s; }
        void main(){
          if (vD.y < 0.0) discard;
          vec2 p = vD.xz / (vD.y + 0.12) * 1.6 + vec2(uT * 0.006, uT * 0.002);
          float d = fbm(p);
          float c = smoothstep(1.0 - uCover, 1.0 - uCover + 0.35, d);
          float thick = smoothstep(0.4, 1.0, fbm(p * 1.7 + 3.0));
          float sunF = pow(max(dot(normalize(vD), normalize(uSun)), 0.0), 6.0);
          vec3 lit = mix(vec3(1.0), uSunCol, 0.35) * (0.78 + sunF * 0.1);
          vec3 shade = mix(vec3(0.5, 0.53, 0.6), vec3(0.3, 0.31, 0.34), uDark);
          vec3 col = mix(lit, shade, thick * 0.65 + uDark * 0.5);
          col = mix(col, vec3(0.05, 0.07, 0.12), uNight);
          float a = c * smoothstep(0.0, 0.12, vD.y) * (1.0 - uNight * 0.6) * (1.0 - sunF * 0.35);
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 24), m);
    this.clouds.frustumCulled = false; this.clouds.renderOrder = -1;
    this.scene.add(this.clouds);
  }

  setTime(t) { this.time = ((t % 24) + 24) % 24; }

  update(dt, focus, force = false, elapsed = 0) {
    this.rain += (this.rainTarget - this.rain) * Math.min(1, dt * 0.5);
    const t = this.time;
    // trajetória do sol (latitude ~23°S): nasce a leste (x+), passa ao norte (z-)
    const dayFrac = (t - 6) / 12;
    const elev = Math.sin(dayFrac * Math.PI) * THREE.MathUtils.degToRad(72);
    const az = Math.PI * dayFrac;
    const sd = this.sunDir.set(Math.cos(az), Math.sin(elev), -Math.sin(az) * 0.45).normalize();
    if (sd.y < -0.0) { /* abaixo do horizonte */ }
    const u = this.sky.material.uniforms;
    u.sunPosition.value.copy(sd);
    u.rayleigh.value = 1.4 + this.rain * 2.5;
    u.turbidity.value = 2.6 + this.rain * 12;
    u.mieCoefficient.value = 0.0016 + this.rain * 0.004;
    const dayAmt = THREE.MathUtils.smoothstep(sd.y, -0.08, 0.18);
    this.night = 1 - dayAmt;
    const dusk = THREE.MathUtils.smoothstep(sd.y, -0.05, 0.05) * (1 - THREE.MathUtils.smoothstep(sd.y, 0.12, 0.35));
    const rainK = 1 - this.rain * 0.7;
    const sunCol = new THREE.Color(1, 0.96, 0.9).lerp(new THREE.Color(1, 0.55, 0.28), dusk);
    this.sun.color.copy(sunCol);
    this.sun.intensity = 3.2 * dayAmt * rainK + 0.0;
    // luz da lua
    if (dayAmt < 0.05) {
      this.sun.color.setRGB(0.6, 0.7, 1.0); this.sun.intensity = 0.55 * (1 - this.rain * 0.6);
      sd.set(-0.4, 0.75, 0.3).normalize();
    }
    this.sun.position.copy(focus).addScaledVector(sd, 200);
    this.sun.target.position.copy(focus);
    // estabiliza sombras (snap à grade de texels)
    const ts = 140 / this.sun.shadow.mapSize.x;
    this.sun.target.position.x = Math.round(focus.x / ts) * ts;
    this.sun.target.position.z = Math.round(focus.z / ts) * ts;
    this.sun.position.copy(this.sun.target.position).addScaledVector(sd, 200);
    this.hemi.intensity = (0.32 + 0.28 * dayAmt) * (1 - this.rain * 0.25);
    this.hemi.color.setRGB(0.75, 0.85, 1.0).lerp(new THREE.Color(0.25, 0.3, 0.5), this.night);
    this.hemi.groundColor.setRGB(0.3, 0.33, 0.22).multiplyScalar(0.4 + 0.6 * dayAmt);
    const fogDay = new THREE.Color(0xc3d3df).lerp(new THREE.Color(0xe8b48a), dusk * 0.6).lerp(new THREE.Color(0x9aa3aa), this.rain);
    const fogNight = new THREE.Color(0x141d30);
    this.scene.fog.color.copy(fogDay).lerp(fogNight, this.night);
    this.scene.fog.density = 0.0014 + this.rain * 0.006;
    this.renderer.toneMappingExposure = 0.6 + 0.04 * dayAmt - this.rain * 0.08 + this.night * 0.55;
    this.sky.visible = true;
    this.stars.material.opacity = Math.max(0, this.night - 0.3) * (1 - this.rain) * 1.4;
    this.nightDome.material.uniforms.uA.value = this.night * 0.92;
    this.stars.position.copy(focus); this.nightDome.position.copy(focus);
    this.clouds.position.copy(focus);
    this.cloudU.uT.value = elapsed; this.cloudU.uSun.value.copy(u.sunPosition.value); this.cloudU.uSunCol.value.copy(sunCol);
    this.cloudU.uCover.value = 0.3 + this.rain * 0.62; this.cloudU.uNight.value = this.night; this.cloudU.uDark.value = this.rain;

    // IBL: regenera quando a hora muda de forma perceptível
    if (force || Math.abs(t - this.lastEnvT) > 0.25 || Math.abs(this.rain - (this.lastEnvRain ?? 0)) > 0.15) {
      const eu = this.envSky.material.uniforms;
      for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) eu[k].value = u[k].value;
      eu.sunPosition.value.copy(u.sunPosition.value);
      if (this.envRT) this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(this.envScene, 0.03);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = 0.02 + 0.06 * dayAmt;
      this.lastEnvT = t; this.lastEnvRain = this.rain;
    }

    // chuva
    this.rainMesh.visible = this.rain > 0.02;
    this.rainMesh.material.uniforms.uA.value = this.rain;
    this.rainMesh.material.uniforms.uT.value = elapsed;
    this.rainMesh.material.uniforms.uCam.value.copy(focus);
  }
}
