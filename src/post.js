import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// Pós-processamento: MSAA, bloom (luzes noturnas, céu), gradação de cor e vinheta.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uSat: { value: 1.05 }, uContrast: { value: 1.06 }, uWarm: { value: 0.015 }, uVig: { value: 0.22 }, uNight: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uSat, uContrast, uWarm, uVig, uNight; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, uSat);
      c.rgb = (c.rgb - 0.18) * uContrast + 0.18;
      c.rgb += vec3(uWarm, uWarm * 0.4, -uWarm * 0.6) * (1.0 - uNight);
      c.rgb = mix(c.rgb, c.rgb * vec3(0.8, 0.9, 1.15), uNight * 0.5);
      vec2 d = vUv - 0.5; c.rgb *= 1.0 - uVig * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = vec4(max(c.rgb, 0.0), c.a);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.25, 0.55, 0.92);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());
    this.enabled = true;
  }
  setSize(w, h, pr) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
  update(night, rain) {
    // limiar em HDR linear (antes do tone mapping): só fontes realmente fortes brilham
    // de dia o bloom fica praticamente desligado (só o disco solar, bem contido); à noite realça postes e LEDs
    this.bloom.strength = 0.03 + night * 0.45;
    this.bloom.threshold = 40 - night * 39;
    this.bloom.radius = 0.35;
    this.bloom.enabled = night > 0.3; // de dia, sem bloom: nada de clarão em volta do sol
    this.grade.uniforms.uNight.value = night;
    this.grade.uniforms.uSat.value = 1.05 - rain * 0.25;
  }
  render(scene, camera) {
    if (this.enabled) this.composer.render(); else this.renderer.render(scene, camera);
  }
}
