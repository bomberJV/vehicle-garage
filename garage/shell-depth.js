// A cutaway shows one translucent exterior surface. Real panes on either side
// of it retain their depth, including panes that cross the skin within a face.
export const shellFragmentShader = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
uniform highp sampler2D skinDepth;
#else
precision mediump float;
uniform mediump sampler2D skinDepth;
#endif
varying mediump vec4 tint;
varying mediump float cut;
varying mediump vec3 vNormal;
varying mediump float vKind;
uniform int layerMode;
uniform sampler2D skinColor;
uniform vec2 inverseSize;
uniform vec3 eyeF;
uniform sampler2D weave;
uniform vec2 weaveRepeat;
uniform float weaveOn;
float band(float x, float center, float width) { float t = (x - center) / width; return exp(-t * t); }
vec3 clearCoat(vec3 base, vec3 n) {
  float facing = clamp(dot(n, eyeF), 0.0, 1.0);
  float altitude = 2.0 * facing * n.z - eyeF.z;
  float softbox = band(altitude, 0.42, 0.23);
  float sky = max(0.0, altitude);
  float light = (0.06 + 0.40 * pow(1.0 - facing, 4.0)) * (0.16 * sky + 0.84 * softbox);
  return base + (vec3(239.0, 243.0, 247.0) / 255.0 - base) * light;
}
vec3 studioPaint(vec3 base, vec3 n, float alloy) {
  float d = dot(n, eyeF);
  float facing = abs(d), side = d < 0.0 ? -1.0 : 1.0;
  vec3 r = 2.0 * facing * n * side - eyeF;
  float ceiling = clamp((r.z + 0.06) / 0.47, 0.0, 1.0);
  float strip = band(r.z, 0.17 + 0.06 * r.x, 0.24) * (0.73 + 0.27 * abs(r.y));
  float floorLight = clamp((-r.z - 0.24) / 0.67, 0.0, 1.0);
  float darkWall = band(r.z, -0.17, 0.24);
  float grazing = pow(1.0 - clamp(facing, 0.0, 1.0), 4.0);
  float illumination = 0.87 + 0.14 * ceiling - 0.17 * darkWall + 0.07 * floorLight + 0.06 * strip;
  float reflected = 0.025 + 0.10 * ceiling + 0.19 * strip + 0.18 * grazing;
  float amount = clamp(reflected * alloy, 0.0, 0.76);
  vec3 sky = vec3(218.0, 230.0, 241.0) / 255.0, ground = vec3(175.0, 159.0, 144.0) / 255.0;
  vec3 environment = sky + (ground - sky) * floorLight;
  return clamp(base * illumination * (1.0 - amount) + environment * amount, 0.0, 1.0);
}
void main() {
  if (cut > 0.0) discard;
  vec4 glass = tint;
  if (weaveOn > 0.5 && vKind > 3.5) {
    vec4 thread = texture2D(weave, vNormal.xy * weaveRepeat);
    glass = vec4(tint.rgb * thread.rgb, tint.a * thread.a);
  }
  if (layerMode == 0) {
    // Paint lit per pixel (vKind is 0 unless the vertex stage handed the normal on).
    if (vKind > 0.5 && vKind < 3.5) {
      vec3 n = normalize(vNormal);
      vec3 rgb = vKind < 1.5 ? clearCoat(tint.rgb, n) : studioPaint(tint.rgb, n, vKind > 2.5 ? 1.33 : 1.0);
      gl_FragColor = vec4(rgb, tint.a);
    } else gl_FragColor = glass;
    return;
  }
  vec2 uv = gl_FragCoord.xy * inverseSize;
  vec4 skin = texture2D(skinColor, uv);
  if (layerMode == 3) { gl_FragColor = skin; return; }
  bool behind = skin.a > 0.0 && gl_FragCoord.z >= texture2D(skinDepth, uv).r;
  if ((layerMode == 1) != behind) discard;
  gl_FragColor = glass;
}`;

export function bindShellTextures(gl,target,read) {
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,read?target.depth:null);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D,read?target.color:null);
}

const isWebGL2=gl=>typeof WebGL2RenderingContext!=='undefined'&&gl instanceof WebGL2RenderingContext;

export function shellTarget(renderer,width,height) {
  const {gl,program}=renderer;
  if(!renderer.shellTarget || renderer.shellTarget.gl!==gl) {
    // WebGL 2 has depth textures built in; WebGL 1 needs the extension.
    const supported=(isWebGL2(gl)||gl.getExtension?.('WEBGL_depth_texture')) &&
      gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT)?.precision>=23;
    const target={gl,supported};
    if(supported) {
      target.mode=gl.getUniformLocation(program,'layerMode');
      target.inverseSize=gl.getUniformLocation(program,'inverseSize');
      gl.uniform1i(gl.getUniformLocation(program,'skinColor'),0);
      gl.uniform1i(gl.getUniformLocation(program,'skinDepth'),1);
      target.framebuffer=gl.createFramebuffer();
      target.color=gl.createTexture();target.depth=gl.createTexture();
    }
    renderer.shellTarget=target;
  }
  const target=renderer.shellTarget;
  if(!target.supported)return null;
  if(target.width!==width||target.height!==height) {
    target.width=width;target.height=height;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER,target.framebuffer);
    // WebGL 2 wants a sized depth format; 24 bits matches the main depth buffer the skin is compared with.
    const sized=isWebGL2(gl);
    for(const [texture,format,type,attachment,internal] of [
      [target.color,gl.RGBA,gl.UNSIGNED_BYTE,gl.COLOR_ATTACHMENT0,gl.RGBA],
      [target.depth,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,gl.DEPTH_ATTACHMENT,sized?gl.DEPTH_COMPONENT24:gl.DEPTH_COMPONENT]
    ]) {
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D,0,internal,width,height,0,format,type,null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,attachment,gl.TEXTURE_2D,texture,0);
    }
    target.complete=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE &&
      gl.getParameter(gl.DEPTH_BITS)>=24;
    gl.bindTexture(gl.TEXTURE_2D,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.uniform2f(target.inverseSize,1/width,1/height);
  }
  return target.complete?target:null;
}
