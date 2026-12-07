"use strict";

// =====================================================================
//  3D Robot Simulation - WebGL
//  Lecture 2 : الـ Transforms (Translation / Rotation / Scale) + الحركة الهرمية للذراع
//  Lecture 3 : مصفوفات 4x4 للـ 3D (Translation / Scaling / Rotation)
//  Lecture 4 : الـ Reflection (الجزء الشمال بيتعمل Mirror من اليمين)
// =====================================================================


// =====================================
// 1. Setup WebGL
// =====================================

const canvas = document.getElementById("canvas");
const gl = canvas.getContext("webgl", { antialias: true, alpha: false });

if (!gl) {
    document.body.innerHTML = "<p style='padding:24px;color:#fff'>WebGL is not supported in this browser.</p>";
    throw new Error("WebGL not supported");
}

// لون الخلفية (نفس لون البعد في الـ Shader علشان الأرضية تدوب فيها)
const BG = [0.02, 0.035, 0.075];


// =====================================
// 2. Shaders
// =====================================

// ---------- (أ) شيدر الأجزاء (الروبوت) ----------
// الـ Vertex Shader: بيطبق الـ Model matrix ثم الـ View-Projection على كل نقطة
const litVS = `
attribute vec3 aPos;
attribute vec3 aNormal;

uniform mat4 uModel;
uniform mat3 uNormalMat;
uniform mat4 uViewProj;

varying vec3 vN;
varying vec3 vW;

void main() {
    vec4 w = uModel * vec4(aPos, 1.0);
    vW = w.xyz;
    vN = normalize(uNormalMat * aNormal);
    gl_Position = uViewProj * w;
}
`;

// الـ Fragment Shader: إضاءة (Key + Fill + Back) + لمعان + انعكاس + Rim + Emissive
const litFS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec3 vN;
varying vec3 vW;

uniform vec3  uBase;
uniform vec3  uEmis;
uniform vec3  uCam;
uniform float uShine;
uniform float uSpec;
uniform float uRim;

const vec3 CYAN = vec3(0.05, 0.8, 1.0);

void main() {
    vec3 N = normalize(vN);
    vec3 V = normalize(uCam - vW);
    vec3 base = pow(uBase, vec3(2.2));

    vec3 Lk = normalize(vec3(-0.55, 0.85, 0.65));   // الضوء الرئيسي
    vec3 Lf = normalize(vec3( 0.85, 0.25, 0.35));   // ضوء تعبئة أزرق
    vec3 Lb = normalize(vec3( 0.00, 0.40,-1.00));   // ضوء خلفي سيان

    float dk = max(dot(N, Lk), 0.0);
    float df = max(dot(N, Lf), 0.0);
    float db = max(dot(N, Lb), 0.0);

    vec3 hemi = mix(vec3(0.015, 0.03, 0.07), vec3(0.10, 0.17, 0.30), N.y * 0.5 + 0.5);
    vec3 diff = hemi
              + vec3(1.0, 0.96, 0.90) * 1.15 * dk
              + vec3(0.25, 0.40, 0.90) * 0.35 * df
              + vec3(0.20, 0.80, 1.00) * 0.55 * db;

    // نور من الأرضية المنوّرة (من تحت)
    diff += CYAN * 0.28 * max(-N.y, 0.0) * smoothstep(1.6, 0.0, vW.y);

    // لمعان (Blinn-Phong)
    vec3 H = normalize(Lk + V);
    float sp = pow(max(dot(N, H), 0.0), uShine) * uSpec;

    // انعكاس بيئة بسيط
    vec3 R = reflect(-V, N);
    float horizon = smoothstep(-0.2, 0.8, R.y);
    vec3 env = mix(vec3(0.01, 0.03, 0.07), vec3(0.35, 0.55, 0.95), horizon)
             + vec3(0.9, 0.95, 1.0) * pow(max(dot(R, Lk), 0.0), 24.0) * 0.7;

    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

    vec3 col = base * diff
             + sp * vec3(1.0, 0.97, 0.92)
             + env * uSpec * (0.25 + 0.75 * fres) * 0.55
             + CYAN * fres * uRim
             + uEmis;

    col = col / (1.0 + 0.25 * col) * 1.15;
    gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}
`;

// ---------- (ب) شيدر الأرضية (شبكة نيون + دواير + ضل + نبضة) ----------
const floorVS = `
attribute vec3 aPos;
uniform mat4 uViewProj;
varying vec3 vW;

void main() {
    vW = aPos;
    gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const floorFS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec3 vW;

uniform vec3  uCam;
uniform vec4  uRobot;   // x, z, ارتفاع القفز, حجم الروبوت
uniform float uTime;

const vec3 BG = vec3(0.02, 0.035, 0.075);

void main() {
    vec2  p    = vW.xz;
    float r    = length(p);
    float dist = length(vW - uCam);

    // --- الشبكة ---
    float sp = 0.8;
    vec2  q  = abs(fract(p / sp - 0.5) - 0.5) * sp;
    float d  = min(q.x, q.y);
    float w  = 0.012 + dist * 0.0022;
    float line = exp(-(d * d) / (w * w)) * clamp(0.035 / w + 0.15, 0.0, 1.0);

    vec2  qm = abs(fract(p / (sp * 4.0) - 0.5) - 0.5) * sp * 4.0;
    float dm = min(qm.x, qm.y);
    float major = exp(-(dm * dm) / (w * w * 2.2)) * clamp(0.05 / w + 0.2, 0.0, 1.0);

    vec3 col = vec3(0.012, 0.025, 0.06) + vec3(0.02, 0.07, 0.15) * exp(-r * 0.28);
    col += vec3(0.10, 0.32, 0.95) * line  * 0.55;
    col += vec3(0.20, 0.55, 1.00) * major * 0.55;

    // --- الدواير المنوّرة ---
    float ring1 = exp(-pow((r - 2.9) / 0.045, 2.0));
    float glow1 = exp(-pow((r - 2.9) / 0.28, 2.0));
    float ring2 = exp(-pow((r - 1.7) / 0.03, 2.0));
    col += vec3(0.15, 0.95, 1.0) * (ring1 * 1.4 + glow1 * 0.28);
    col += vec3(0.10, 0.70, 0.9) * ring2 * 0.55;

    // --- نبضة بتطلع من الروبوت ---
    vec2  rp = p - uRobot.xy;
    float ph = fract(uTime * 0.25);
    col += vec3(0.1, 0.7, 1.0) * exp(-pow((length(rp) - ph * 3.2) / 0.06, 2.0)) * (1.0 - ph) * 0.5;

    // --- ضل الروبوت + نور تحته ---
    vec2  sv   = rp / (vec2(0.42, 0.30) * uRobot.w);
    float sd   = dot(sv, sv);
    float lift = 1.0 / (1.0 + uRobot.z * 2.5);
    float sh   = smoothstep(1.0, 0.0, sd) * 0.75 * lift;
    col *= 1.0 - sh;
    col += vec3(0.1, 0.6, 0.9) * exp(-sd * 0.5) * 0.12 * lift;

    col = col / (1.0 + col * 0.3);
    col = pow(col, vec3(1.0 / 2.2));
    col = mix(col, BG, smoothstep(7.0, 22.0, dist));

    gl_FragColor = vec4(col, 1.0);
}
`;

// ---------- (ج) شيدر النقط (الجسيمات + توهج العيون) ----------
const pointVS = `
attribute vec3  aPos;
attribute float aSeed;

uniform mat4  uViewProj;
uniform float uTime;
uniform float uAnimate;
uniform float uSize;
uniform float uPxScale;
uniform float uMaxSize;
uniform vec3  uPos;

varying float vFade;

void main() {
    vec3 p = uPos;
    vFade = 1.0;
    if (uAnimate > 0.5) {
        float t = uTime * (0.08 + 0.1 * aSeed) + aSeed * 10.0;
        float y = fract(t) * 3.2;
        p = vec3(aPos.x + 0.25 * sin(uTime * 0.5 + aSeed * 20.0),
                 y,
                 aPos.z + 0.25 * cos(uTime * 0.4 + aSeed * 17.0));
        vFade = sin(fract(t) * 3.14159);
    }
    vec4 c = uViewProj * vec4(p, 1.0);
    gl_Position = c;
    gl_PointSize = clamp(uSize * uPxScale / c.w, 1.0, uMaxSize);
}
`;

const pointFS = `
precision mediump float;

uniform vec3  uColor;
uniform float uAlpha;
varying float vFade;

void main() {
    vec2  d = gl_PointCoord - 0.5;
    float r = dot(d, d) * 4.0;
    if (r > 1.0) discard;
    float a = exp(-r * 5.0) * uAlpha * vFade;
    gl_FragColor = vec4(uColor * a, a);
}
`;

function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(s));
    }
    return s;
}

// بيعمل Program ويجيب أماكن الـ uniforms
function makeProgram(vsSrc, fsSrc, attribs, uniforms) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
    attribs.forEach((name, i) => gl.bindAttribLocation(prog, i, name));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        console.error(gl.getProgramInfoLog(prog));
    }
    const u = {};
    uniforms.forEach(n => { u[n] = gl.getUniformLocation(prog, n); });
    return { prog, u };
}

const litP = makeProgram(litVS, litFS, ["aPos", "aNormal"],
    ["uModel", "uNormalMat", "uViewProj", "uBase", "uEmis", "uCam", "uShine", "uSpec", "uRim"]);

const floorP = makeProgram(floorVS, floorFS, ["aPos"],
    ["uViewProj", "uCam", "uRobot", "uTime"]);

const pointP = makeProgram(pointVS, pointFS, ["aPos", "aSeed"],
    ["uViewProj", "uTime", "uAnimate", "uSize", "uPxScale", "uMaxSize", "uPos", "uColor", "uAlpha"]);


// =====================================
// 3. Matrices 4x4 (Lecture 3)
// =====================================

// المصفوفات Column-major (زي ما WebGL عاوزها)
// العنصر (صف r , عمود c) مكانه c*4 + r

// ضرب مصفوفتين: C = A × B
function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
        for (let r = 0; r < 4; r++) {
            o[c * 4 + r] = a[r]     * b[c * 4]
                         + a[4 + r] * b[c * 4 + 1]
                         + a[8 + r] * b[c * 4 + 2]
                         + a[12 + r] * b[c * 4 + 3];
        }
    }
    return o;
}

// بيضرب كذا مصفوفة ورا بعض من الشمال لليمين
function chain(...ms) {
    return ms.reduce((acc, m) => mul(acc, m));
}

// Translation T(tx, ty, tz)
function T(x, y, z) {
    return new Float32Array([1, 0, 0, 0,
                             0, 1, 0, 0,
                             0, 0, 1, 0,
                             x, y, z, 1]);
}

// Scaling S(sx, sy, sz)   (لو sx = -1 يبقى Reflection حوالين مستوى YZ)
function S(x, y, z) {
    return new Float32Array([x, 0, 0, 0,
                             0, y, 0, 0,
                             0, 0, z, 0,
                             0, 0, 0, 1]);
}

const rad = d => d * Math.PI / 180;

// Rotation حوالين المحاور (الزاوية بالدرجات)
function Rx(deg) {
    const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
    return new Float32Array([1, 0, 0, 0,
                             0, c, s, 0,
                             0,-s, c, 0,
                             0, 0, 0, 1]);
}
function Ry(deg) {
    const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
    return new Float32Array([c, 0,-s, 0,
                             0, 1, 0, 0,
                             s, 0, c, 0,
                             0, 0, 0, 1]);
}
function Rz(deg) {
    const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
    return new Float32Array([ c, s, 0, 0,
                             -s, c, 0, 0,
                              0, 0, 1, 0,
                              0, 0, 0, 1]);
}

// Perspective Projection
function perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2);
    return new Float32Array([f / aspect, 0, 0, 0,
                             0, f, 0, 0,
                             0, 0, (far + near) / (near - far), -1,
                             0, 0, 2 * far * near / (near - far), 0]);
}

// View matrix (الكاميرا بتبص على نقطة)
function lookAt(eye, c, up) {
    let zx = eye[0] - c[0], zy = eye[1] - c[1], zz = eye[2] - c[2];
    let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([xx, yx, zx, 0,
                             xy, yy, zy, 0,
                             xz, yz, zz, 0,
                             -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
                             -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
                             -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
}

// مصفوفة الـ Normals = Inverse-Transpose للجزء 3x3 (علشان الإضاءة تفضل صح مع الـ Scaling)
function normalMatrix(m) {
    const a = [m[0], m[1], m[2]], b = [m[4], m[5], m[6]], c = [m[8], m[9], m[10]];
    const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const bc = cross(b, c), ca = cross(c, a), ab = cross(a, b);
    let det = a[0] * bc[0] + a[1] * bc[1] + a[2] * bc[2];
    if (Math.abs(det) < 1e-8) det = 1e-8;
    const k = 1 / det;
    return new Float32Array([bc[0] * k, bc[1] * k, bc[2] * k,
                             ca[0] * k, ca[1] * k, ca[2] * k,
                             ab[0] * k, ab[1] * k, ab[2] * k]);
}


// =====================================
// 4. Meshes (الأشكال الهندسية)
// =====================================

// كل Mesh = نقط (مكان + Normal) + indices للمثلثات

function makeMesh(verts, indices) {
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    return { vb, ib, count: indices.length };
}

// كورة نصف قطرها 1 (بنعمل منها Ellipsoid بالـ Scaling)
function sphereMesh(lat, lon) {
    const v = [], idx = [];
    for (let i = 0; i <= lat; i++) {
        const th = i * Math.PI / lat;
        for (let j = 0; j <= lon; j++) {
            const ph = j * 2 * Math.PI / lon;
            const x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
            v.push(x, y, z, x, y, z);
        }
    }
    for (let i = 0; i < lat; i++) {
        for (let j = 0; j < lon; j++) {
            const a = i * (lon + 1) + j, b = a + lon + 1;
            idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    return makeMesh(v, idx);
}

// أسطوانة نصف قطرها 1 وطولها 1 (من -0.5 لـ +0.5 على محور Y)
function cylinderMesh(seg) {
    const v = [], idx = [];
    for (let j = 0; j <= seg; j++) {
        const a = j * 2 * Math.PI / seg, c = Math.cos(a), s = Math.sin(a);
        v.push(c, -0.5, s, c, 0, s);
        v.push(c,  0.5, s, c, 0, s);
    }
    for (let j = 0; j < seg; j++) {
        const k = j * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    // الغطاء من فوق وتحت
    [[0.5, 1], [-0.5, -1]].forEach(([y, ny]) => {
        const base = v.length / 6;
        v.push(0, y, 0, 0, ny, 0);
        for (let j = 0; j <= seg; j++) {
            const a = j * 2 * Math.PI / seg;
            v.push(Math.cos(a), y, Math.sin(a), 0, ny, 0);
        }
        for (let j = 0; j < seg; j++) {
            if (ny > 0) idx.push(base, base + 1 + j + 1, base + 1 + j);
            else        idx.push(base, base + 1 + j, base + 1 + j + 1);
        }
    });
    return makeMesh(v, idx);
}

// صندوق طول ضلعه 1
function boxMesh() {
    const v = [], idx = [];
    const faces = [
        [[ 0, 0, 1], [-1,-1, 1], [ 1,-1, 1], [ 1, 1, 1], [-1, 1, 1]],
        [[ 0, 0,-1], [ 1,-1,-1], [-1,-1,-1], [-1, 1,-1], [ 1, 1,-1]],
        [[ 1, 0, 0], [ 1,-1, 1], [ 1,-1,-1], [ 1, 1,-1], [ 1, 1, 1]],
        [[-1, 0, 0], [-1,-1,-1], [-1,-1, 1], [-1, 1, 1], [-1, 1,-1]],
        [[ 0, 1, 0], [-1, 1, 1], [ 1, 1, 1], [ 1, 1,-1], [-1, 1,-1]],
        [[ 0,-1, 0], [-1,-1,-1], [ 1,-1,-1], [ 1,-1, 1], [-1,-1, 1]]
    ];
    faces.forEach((f, i) => {
        const n = f[0];
        for (let k = 1; k <= 4; k++) v.push(f[k][0] * 0.5, f[k][1] * 0.5, f[k][2] * 0.5, n[0], n[1], n[2]);
        const b = i * 4;
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    return makeMesh(v, idx);
}

// حلقة (Torus) نصف قطرها 1 وسمك الأنبوب 0.3
function torusMesh(seg, tube) {
    const v = [], idx = [], r = 0.3;
    for (let i = 0; i <= seg; i++) {
        const u = i * 2 * Math.PI / seg;
        for (let j = 0; j <= tube; j++) {
            const w = j * 2 * Math.PI / tube;
            const x = (1 + r * Math.cos(w)) * Math.cos(u);
            const z = (1 + r * Math.cos(w)) * Math.sin(u);
            const y = r * Math.sin(w);
            v.push(x, y, z, Math.cos(w) * Math.cos(u), Math.sin(w), Math.cos(w) * Math.sin(u));
        }
    }
    for (let i = 0; i < seg; i++) {
        for (let j = 0; j < tube; j++) {
            const a = i * (tube + 1) + j, b = a + tube + 1;
            idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    return makeMesh(v, idx);
}

const SPHERE = sphereMesh(24, 32);
const CYL    = cylinderMesh(32);
const BOX    = boxMesh();
const TORUS  = torusMesh(32, 12);

// أرضية كبيرة
const floorBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, floorBuf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -40, 0, -40,   40, 0, -40,   -40, 0, 40,   40, 0, 40
]), gl.STATIC_DRAW);

// جسيمات مضيئة بتطلع لفوق
const PARTICLES = 140;
const pData = [];
for (let i = 0; i < PARTICLES; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.8 + Math.sqrt(Math.random()) * 4.0;
    pData.push(Math.cos(a) * r, 0, Math.sin(a) * r, Math.random());
}
const pBuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pData), gl.STATIC_DRAW);

const MAX_POINT = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];


// =====================================
// 5. Materials (خامات الأجزاء)
// =====================================

const MAT = {
    silver: { base: [0.86, 0.90, 0.97], emis: [0, 0, 0], shine: 60, spec: 0.9, rim: 0.45 },
    joint:  { base: [0.42, 0.47, 0.62], emis: [0, 0, 0], shine: 40, spec: 0.7, rim: 0.35 },
    dark:   { base: [0.04, 0.05, 0.09], emis: [0, 0, 0], shine: 90, spec: 1.0, rim: 0.25 },
    orange: { base: [1.00, 0.46, 0.08], emis: [0, 0, 0], shine: 45, spec: 0.6, rim: 0.30 },
    screen: { base: [0.02, 0.04, 0.07], emis: [0.00, 0.03, 0.05], shine: 80, spec: 0.9, rim: 0.10 }
};

const glow = (c, k) => ({ base: [0.02, 0.05, 0.08], emis: [c[0] * k, c[1] * k, c[2] * k], shine: 20, spec: 0.1, rim: 0 });


// =====================================
// 6. Draw helpers
// =====================================

let camPos = [0, 2, 6];
let viewProj = new Float32Array(16);
let glowList = [];     // أماكن التوهج اللي هنرسمها في الآخر

function setAttribs(n) {
    for (let i = 0; i < 2; i++) {
        if (i < n) gl.enableVertexAttribArray(i);
        else       gl.disableVertexAttribArray(i);
    }
}

// بيرسم Mesh واحد بـ Model matrix وخامة
function drawMesh(mesh, model, m) {
    const u = litP.u;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vb);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ib);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);

    gl.uniformMatrix4fv(u.uModel, false, model);
    gl.uniformMatrix3fv(u.uNormalMat, false, normalMatrix(model));
    gl.uniform3fv(u.uBase, m.base);
    gl.uniform3fv(u.uEmis, m.emis);
    gl.uniform1f(u.uShine, m.shine);
    gl.uniform1f(u.uSpec, m.spec);
    gl.uniform1f(u.uRim, m.rim);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
}

// جزء = Parent × Translation(مكانه) × Scaling(حجمه)
function part(mesh, parent, tx, ty, tz, sx, sy, sz, m) {
    const model = mul(parent, mul(T(tx, ty, tz), S(sx, sy, sz)));
    drawMesh(mesh, model, m);
    return model;
}

// بيحط توهج قدام جزء منوّر
function addGlow(model, color, size, alpha, push) {
    const p = [model[12] + model[8] * push, model[13] + model[9] * push, model[14] + model[10] * push];
    glowList.push({ p, color, size, alpha });
}


// =====================================
// 7. Robot State (قيم السلايدرات)
// =====================================

const DEFAULT = {
    headTurn: 0, headNod: 0, headSize: 1,
    lArm: 0, rArm: 0, lSwing: 0, rSwing: 0, lElbow: 0, rElbow: 0,
    lLeg: 0, rLeg: 0, lKnee: 0, rKnee: 0,
    x: 0, z: 0, yaw: 0, size: 1
};

let st = { ...DEFAULT };

// تعريف السلايدرات (بتتعمل في الصفحة بالـ JavaScript)
const GROUPS = [
    { title: "Head", caption: "Head", items: [
        { k: "headTurn", label: "Head turn", min: -70, max: 70,  step: 1,    unit: "°" },
        { k: "headNod",  label: "Head nod",  min: -30, max: 30,  step: 1,    unit: "°" },
        { k: "headSize", label: "Head size", min: 0.7, max: 1.6, step: 0.01, unit: "x" }
    ]},
    { title: "Arms and elbows", caption: "Arms", items: [
        { k: "lArm",   label: "Left arm",    min: 0,   max: 170, step: 1, unit: "°" },
        { k: "rArm",   label: "Right arm",   min: 0,   max: 170, step: 1, unit: "°" },
        { k: "lSwing", label: "Left swing",  min: -90, max: 90,  step: 1, unit: "°" },
        { k: "rSwing", label: "Right swing", min: -90, max: 90,  step: 1, unit: "°" },
        { k: "lElbow", label: "Left elbow",  min: 0,   max: 140, step: 1, unit: "°" },
        { k: "rElbow", label: "Right elbow", min: 0,   max: 140, step: 1, unit: "°" }
    ]},
    { title: "Legs", caption: "Legs", items: [
        { k: "lLeg",  label: "Left leg",   min: -45, max: 60,  step: 1, unit: "°" },
        { k: "rLeg",  label: "Right leg",  min: -45, max: 60,  step: 1, unit: "°" },
        { k: "lKnee", label: "Left knee",  min: 0,   max: 100, step: 1, unit: "°" },
        { k: "rKnee", label: "Right knee", min: 0,   max: 100, step: 1, unit: "°" }
    ]},
    { title: "Position and size", caption: "Move / Scale", items: [
        { k: "x",    label: "Move left/right", min: -2.5, max: 2.5, step: 0.01, unit: "" },
        { k: "z",    label: "Move fwd/back",   min: -2.5, max: 2.5, step: 0.01, unit: "" },
        { k: "yaw",  label: "Turn robot",      min: -180, max: 180, step: 1,    unit: "°" },
        { k: "size", label: "Robot size",      min: 0.6,  max: 1.6, step: 0.01, unit: "x" }
    ]}
];

const ui = {};       // k -> { input, output }

function fmt(item, v) {
    return (item.step < 1 ? v.toFixed(2) : Math.round(v)) + item.unit;
}

function setVal(k, v, item) {
    st[k] = v;
    const o = ui[k];
    if (o) { o.input.value = v; o.output.textContent = fmt(o.item, v); }
}

// بناء لوحة السلايدرات
const panel = document.getElementById("panel");
GROUPS.forEach(g => {
    const box = document.createElement("div");
    box.className = "group";
    box.innerHTML = `<h3>${g.title}</h3><div class="rows"></div>`;
    const rows = box.querySelector(".rows");

    g.items.forEach(item => {
        const row = document.createElement("div");
        row.className = "ctl";
        row.innerHTML = `
            <label for="s_${item.k}">${item.label}</label>
            <button class="step" type="button" aria-label="decrease">-</button>
            <input id="s_${item.k}" type="range" min="${item.min}" max="${item.max}" step="${item.step}" value="${DEFAULT[item.k]}">
            <button class="step" type="button" aria-label="increase">+</button>
            <output></output>`;
        rows.appendChild(row);

        const input = row.querySelector("input");
        const output = row.querySelector("output");
        const [minus, plus] = row.querySelectorAll(".step");
        ui[item.k] = { input, output, item };
        output.textContent = fmt(item, DEFAULT[item.k]);

        input.addEventListener("input", () => {
            st[item.k] = parseFloat(input.value);
            output.textContent = fmt(item, st[item.k]);
            say(g.caption);
        });

        // أزرار + و - (الضغط المستمر بيكرر)
        const bump = dir => {
            const amount = (item.max - item.min) / 24 * dir;
            const v = Math.max(item.min, Math.min(item.max, st[item.k] + amount));
            setVal(item.k, v);
            say(g.caption);
        };
        [[minus, -1], [plus, 1]].forEach(([btn, dir]) => {
            let timer = null;
            const stop = () => { clearInterval(timer); timer = null; };
            btn.addEventListener("pointerdown", () => { bump(dir); stop(); timer = setInterval(() => bump(dir), 70); });
            ["pointerup", "pointerleave", "pointercancel"].forEach(e => btn.addEventListener(e, stop));
        });
    });
    panel.appendChild(box);
});


// =====================================
// 8. Actions (Walk / Wave / Dance / Jump)
// =====================================

const actions = { walk: false, wave: false, dance: false, autoRotate: false };
const W = { walk: 0, wave: 0, dance: 0 };       // وزن كل حركة (بيتغير بنعومة)
let walkPhase = 0, danceT = 0, waveT = 0;
let jump = { t: -1 };                            // t < 0 يعني مش بيقفز
const JUMP_TIME = 0.95;

const captionEl = document.getElementById("caption");
const DEFAULT_CAPTION = "3D Robot - WebGL";
let captionTimer = null;

function say(text, ms) {
    captionEl.textContent = text;
    clearTimeout(captionTimer);
    captionTimer = setTimeout(() => { captionEl.textContent = DEFAULT_CAPTION; }, ms || 1800);
}

const btn = id => document.getElementById(id);

function refreshButtons() {
    btn("btnWalk").classList.toggle("on", actions.walk);
    btn("btnWave").classList.toggle("on", actions.wave);
    btn("btnDance").classList.toggle("on", actions.dance);
    btn("btnAuto").classList.toggle("on", actions.autoRotate);
}

btn("btnWalk").addEventListener("click", () => {
    actions.walk = !actions.walk;
    if (actions.walk) actions.dance = false;
    say(actions.walk ? "Walk" : "Stop");
    refreshButtons();
});
btn("btnStop").addEventListener("click", () => {
    actions.walk = actions.wave = actions.dance = false;
    say("Stop");
    refreshButtons();
});
btn("btnWave").addEventListener("click", () => {
    actions.wave = !actions.wave;
    say(actions.wave ? "Wave" : "Stop");
    refreshButtons();
});
btn("btnDance").addEventListener("click", () => {
    actions.dance = !actions.dance;
    if (actions.dance) actions.walk = false;
    say(actions.dance ? "Dance" : "Stop");
    refreshButtons();
});
btn("btnJump").addEventListener("click", () => {
    if (jump.t < 0) { jump.t = 0; say("Jump"); }
});
btn("btnAuto").addEventListener("click", () => {
    actions.autoRotate = !actions.autoRotate;
    say(actions.autoRotate ? "Auto-rotate camera" : "Auto-rotate off");
    refreshButtons();
});
btn("btnReset").addEventListener("click", resetAll);

function resetAll() {
    actions.walk = actions.wave = actions.dance = actions.autoRotate = false;
    jump.t = -1;
    Object.keys(DEFAULT).forEach(k => setVal(k, DEFAULT[k]));
    cam.tYaw = cam.yaw + wrap(0 - cam.yaw);
    cam.tPitch = 0.30;
    cam.tDist = 4.7;
    say("Reset");
    refreshButtons();
}

// بيرجع الزاوية في المدى (-π , π)
function wrap(a) {
    while (a > Math.PI)  a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
}

// الحركة بتتحسب كـ "إضافة" فوق قيم السلايدرات
function blankAnim() {
    return {
        dx: 0, dy: 0, dz: 0, dyaw: 0, sy: 1,
        headTurn: 0, headNod: 0,
        lArm: 0, rArm: 0, lSwing: 0, rSwing: 0, lElbow: 0, rElbow: 0, lWave: 0, rWave: 0,
        lLeg: 0, rLeg: 0, lKnee: 0, rKnee: 0,
        twist: 0, lean: 0
    };
}

let level = 0.2;       // قوة الـ Equalizer في الصدر

function computeAnim(dt) {
    const k = 1 - Math.exp(-dt * 6);
    W.walk  += ((actions.walk  ? 1 : 0) - W.walk)  * k;
    W.wave  += ((actions.wave  ? 1 : 0) - W.wave)  * k;
    W.dance += ((actions.dance ? 1 : 0) - W.dance) * k;

    const a = blankAnim();

    // ---------- Walk ----------
    if (W.walk > 0.001) {
        walkPhase += dt * 5.2;
        const w = W.walk, s = Math.sin(walkPhase), c = Math.cos(walkPhase);
        a.lLeg  += w * 30 * s;
        a.rLeg  -= w * 30 * s;
        a.lKnee += w * (8 + 42 * Math.max(0,  c));
        a.rKnee += w * (8 + 42 * Math.max(0, -c));
        a.lSwing += w * -35 * s;
        a.rSwing += w *  35 * s;
        a.lElbow += w * (18 + 10 * Math.max(0, -s));
        a.rElbow += w * (18 + 10 * Math.max(0,  s));
        a.dy    += w * 0.03 * Math.abs(c);
        a.twist += w * 7 * s;
        a.headTurn -= w * 4 * s;

        // الروبوت بيمشي لقدّام، ولو وصل لحافة المنصة بيلف ناحية النص
        const speed = 0.6 * st.size * w * dt;
        const yawR = rad(st.yaw);
        let nx = st.x + Math.sin(yawR) * speed;
        let nz = st.z + Math.cos(yawR) * speed;
        const dist = Math.hypot(nx, nz);
        if (dist > 2.3) {
            const want = Math.atan2(-nx, -nz);
            const diff = wrap(want - yawR);
            st.yaw += (diff * Math.min(1, dt * 2.5)) * 180 / Math.PI;
        }
        st.x = Math.max(-2.5, Math.min(2.5, nx));
        st.z = Math.max(-2.5, Math.min(2.5, nz));
        st.yaw = wrap(rad(st.yaw)) * 180 / Math.PI;
        setVal("x", st.x); setVal("z", st.z); setVal("yaw", st.yaw);
    }

    // ---------- Wave ----------
    if (W.wave > 0.001) {
        waveT += dt * 9;
        const w = W.wave;
        a.rArm   += w * 150;
        a.rElbow += w * 35;
        a.rWave  += w * 28 * Math.sin(waveT);
        a.headTurn += w * -10;
    }

    // ---------- Dance ----------
    if (W.dance > 0.001) {
        danceT += dt * 7;
        const w = W.dance, t = danceT, s = Math.sin(t);
        a.dy    += w * 0.05 * Math.abs(s);
        a.lArm  += w * (70 + 60 * s);
        a.rArm  += w * (70 - 60 * s);
        a.lElbow += w * (30 + 25 * Math.sin(t + 1));
        a.rElbow += w * (30 + 25 * Math.sin(t + 1 + Math.PI));
        a.lKnee += w * 35 * Math.max(0,  s);
        a.rKnee += w * 35 * Math.max(0, -s);
        a.lLeg  += w * 12 * Math.max(0,  s);
        a.rLeg  += w * 12 * Math.max(0, -s);
        a.twist += w * 18 * s;
        a.dyaw  += w * 30 * Math.sin(t * 0.5);
        a.dx    += w * 0.12 * Math.sin(t * 0.5);
        a.headNod  += w * 12 * Math.sin(t * 2);
        a.headTurn += w * 20 * s;
    }

    // ---------- Jump ----------
    let height = 0;
    if (jump.t >= 0) {
        jump.t += dt;
        const u = jump.t / JUMP_TIME;
        if (u >= 1) {
            jump.t = -1;
        } else {
            // نزول للاستعداد (0 → 0.2) ثم فرد الرجلين وقت الطيران (0.2 → 0.3)
            const crouchIn  = u < 0.2 ? Math.sin(u / 0.2 * Math.PI / 2)
                            : (u < 0.3 ? Math.cos((u - 0.2) / 0.1 * Math.PI / 2) : 0);
            // امتصاص الهبوط (0.8 → 0.9) ثم الوقوف (0.9 → 1)
            const crouchOut = u < 0.8 ? 0
                            : (u < 0.9 ? 0.8 * Math.sin((u - 0.8) / 0.1 * Math.PI / 2)
                                       : 0.8 * Math.cos((u - 0.9) / 0.1 * Math.PI / 2));
            const c = Math.max(crouchIn, crouchOut);
            const v = Math.min(1, Math.max(0, (u - 0.24) / 0.56));
            const h = 4 * v * (1 - v);
            height = h * 0.9;
            a.dy    += height - c * 0.12;
            a.lKnee += 70 * c + 25 * h;
            a.rKnee += 70 * c + 25 * h;
            a.lLeg  += 35 * c;
            a.rLeg  += 35 * c;
            a.lArm  += 110 * h;
            a.rArm  += 110 * h;
            a.lSwing += -30 * c;
            a.rSwing += -30 * c;
            a.sy    += 0.08 * h - 0.06 * c;
        }
    }
    a.height = height;

    // قوة الـ Equalizer بتزيد مع الحركة
    const target = 0.25 + 0.75 * Math.max(W.walk * 0.7, W.dance, W.wave * 0.5, jump.t >= 0 ? 0.8 : 0);
    level += (target - level) * Math.min(1, dt * 5);

    return a;
}


// =====================================
// 9. Draw Robot (الحركة الهرمية)
// =====================================

// الرجل: Hip → Thigh → Knee → Shin → Foot
function drawLeg(base, hip, knee) {
    let m = mul(base, T(0.12, 0.72, 0));
    m = mul(m, Rx(-hip));                                         // دوران الفخذ حوالين الحوض

    part(SPHERE, m, 0, 0, 0, 0.065, 0.065, 0.065, MAT.joint);     // مفصل الحوض
    part(CYL,    m, 0, -0.16, 0, 0.055, 0.28, 0.055, MAT.silver); // الفخذ
    part(TORUS,  m, 0, -0.05, 0, 0.06, 0.07, 0.06, MAT.orange);

    const k = chain(m, T(0, -0.30, 0), Rx(knee));                 // الركبة (تابعة للفخذ)
    part(SPHERE, k, 0, 0, 0, 0.065, 0.065, 0.065, MAT.joint);
    part(CYL,    k, 0, -0.15, 0, 0.05, 0.28, 0.05, MAT.silver);   // الساق
    part(TORUS,  k, 0, -0.24, 0, 0.055, 0.06, 0.055, MAT.orange);

    // القدم بتفضل مستوية مع الأرض (بنلغي دوران الفخذ والركبة)
    const f = chain(k, T(0, -0.30, 0), Rx(hip - knee));
    part(SPHERE, f, 0, 0, 0, 0.05, 0.05, 0.05, MAT.joint);
    part(SPHERE, f, 0, -0.07, 0.04, 0.09, 0.055, 0.14, MAT.orange);
}

// الذراع: Shoulder → Upper arm → Elbow → Forearm → Hand
function drawArm(base, raise, swing, elbow, waveZ) {
    let m = mul(base, T(0.30, 1.20, 0));
    m = chain(m, Rz(raise), Rx(-swing));                          // دوران الكتف

    part(SPHERE, m, 0, 0, 0, 0.075, 0.075, 0.075, MAT.joint);     // الكتف
    part(CYL,    m, 0, -0.15, 0, 0.05, 0.26, 0.05, MAT.silver);   // الذراع
    part(TORUS,  m, 0, -0.06, 0, 0.056, 0.07, 0.056, MAT.orange);

    const e = chain(m, T(0, -0.28, 0), Rx(-elbow), Rz(waveZ));    // الكوع (تابع للذراع)
    part(SPHERE, e, 0, 0, 0, 0.06, 0.06, 0.06, MAT.joint);
    part(CYL,    e, 0, -0.14, 0, 0.045, 0.24, 0.045, MAT.silver); // الساعد
    part(TORUS,  e, 0, -0.21, 0, 0.05, 0.06, 0.05, MAT.orange);
    part(SPHERE, e, 0, -0.29, 0, 0.06, 0.06, 0.06, MAT.silver);   // اليد
}

function drawRobot(P, A, t) {

    // ---------- الروبوت كله: Translation × Rotation × Scaling ----------
    const sxz = 1 / Math.sqrt(A.sy);
    const root = chain(
        T(P.x + A.dx, A.dy, P.z + A.dz),
        Ry(P.yaw + A.dyaw),
        S(st.size * sxz, st.size * A.sy, st.size * sxz)
    );

    // الجزء الشمال = Reflection للجزء اليمين (Scale بـ -1 على X) - محاضرة 4
    const MIRROR = S(-1, 1, 1);

    // ---------- الرجلين + الحوض ----------
    drawLeg(root, P.rLeg, P.rKnee);
    drawLeg(mul(root, MIRROR), P.lLeg, P.lKnee);

    part(SPHERE, root, 0, 0.74, 0, 0.20, 0.10, 0.16, MAT.joint);          // الحوض
    part(CYL,    root, 0, 0.79, 0, 0.13, 0.10, 0.13, MAT.dark);           // الوسط

    // ---------- الجزء العلوي (بيلف حوالين الوسط) ----------
    const up = chain(root, T(0, 0.78, 0), Ry(P.twist), Rx(P.lean), T(0, -0.78, 0));

    part(SPHERE, up, 0, 1.04, 0, 0.27, 0.30, 0.22, MAT.silver);           // الجسم

    // شاشة الصدر + Equalizer متحرك
    part(BOX, up, 0, 1.07, 0.20, 0.22, 0.15, 0.03, MAT.screen);
    for (let i = 0; i < 5; i++) {
        const hgt = 0.02 + 0.085 * (0.35 + 0.65 * level) * Math.abs(Math.sin(t * 3.2 + i * 1.7));
        part(BOX, up, -0.08 + i * 0.04, 1.005 + hgt / 2, 0.222, 0.026, hgt, 0.012, glow([0.1, 0.9, 1.0], 1.6));
    }
    const chest = mul(up, T(0, 1.07, 0.23));
    addGlow(chest, [0.1, 0.7, 1.0], 0.55, 0.22, 0);

    // الرقبة
    part(CYL, up, 0, 1.33, 0, 0.07, 0.1, 0.07, MAT.dark);

    // ---------- الرأس (Rotation + Scaling) ----------
    const h = chain(up, T(0, 1.36, 0), Ry(P.headTurn), Rx(P.headNod), S(P.headSize, P.headSize, P.headSize));
    part(SPHERE, h, 0, 0.25, 0, 0.27, 0.235, 0.25, MAT.silver);           // الرأس
    part(SPHERE, h, 0, 0.25, 0.17, 0.21, 0.15, 0.10, MAT.dark);           // الـ Visor

    // العينين (بتغمّض كل فترة)
    const blinkT = t % 3.6;
    const blink = blinkT < 0.16 ? Math.max(0.1, Math.abs(1 - blinkT / 0.08)) : 1;
    [-1, 1].forEach(sd => {
        const eye = part(SPHERE, h, sd * 0.085, 0.27, 0.255, 0.045, 0.05 * blink, 0.02, glow([0.1, 0.95, 1.0], 2.2));
        addGlow(eye, [0.1, 0.9, 1.0], 0.2, 0.85, 1.4);
    });
    part(BOX, h, 0, 0.195, 0.262, 0.07, 0.012, 0.01, glow([0.1, 0.95, 1.0], 1.8));   // الفم

    // الودان
    [-1, 1].forEach(sd => {
        const ear = chain(h, T(sd * 0.275, 0.25, 0), Rz(90));
        part(CYL,    ear, 0, 0, 0, 0.075, 0.05, 0.075, MAT.orange);
        part(SPHERE, ear, 0, sd > 0 ? -0.03 : 0.03, 0, 0.05, 0.02, 0.05, MAT.joint);
    });

    // الهوائي (Antenna) بيلمع
    part(CYL, h, 0, 0.53, 0, 0.012, 0.12, 0.012, MAT.joint);
    const pulse = 0.8 + 0.5 * Math.sin(t * 4);
    const tip = part(SPHERE, h, 0, 0.60, 0, 0.032, 0.032, 0.032, glow([1.0, 0.72, 0.1], pulse * 1.6));
    addGlow(tip, [1.0, 0.7, 0.15], 0.16, 0.5 + 0.3 * Math.sin(t * 4), 0);

    // ---------- الدراعين ----------
    drawArm(up, P.rArm, P.rSwing, P.rElbow, P.rWave);
    drawArm(mul(up, MIRROR), P.lArm, P.lSwing, P.lElbow, P.lWave);
}


// =====================================
// 10. Camera (Orbit)
// =====================================

const cam = {
    yaw: 0, pitch: 0.30, dist: 4.7,
    tYaw: 0, tPitch: 0.30, tDist: 4.7,
    target: [0, 0.95, 0], fov: 38 * Math.PI / 180
};

const VIEWS = {
    front: [0, 0.30],
    side:  [Math.PI / 2, 0.12],
    back:  [Math.PI, 0.25],
    top:   [0, 1.35]
};

document.querySelectorAll("[data-view]").forEach(b => {
    b.addEventListener("click", () => {
        const [y, p] = VIEWS[b.dataset.view];
        cam.tYaw = cam.yaw + wrap(y - cam.yaw);
        cam.tPitch = p;
        say("Camera: " + b.textContent);
    });
});

// سحب الماوس / اللمس بيلف الكاميرا، والعجلة أو الـ Pinch بيعمل Zoom
const pointers = new Map();
let pinchStart = 0, distStart = 0;

canvas.addEventListener("pointerdown", e => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
        distStart = cam.tDist;
    }
});
canvas.addEventListener("pointermove", e => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;

    if (pointers.size === 1) {
        cam.tYaw   -= dx * 0.008;
        cam.tPitch  = Math.max(0.05, Math.min(1.4, cam.tPitch + dy * 0.006));
        say("Camera: drag to orbit", 900);
    } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        cam.tDist = Math.max(2.8, Math.min(11, distStart * pinchStart / Math.max(d, 1)));
    }
});
["pointerup", "pointercancel"].forEach(ev => canvas.addEventListener(ev, e => pointers.delete(e.pointerId)));

canvas.addEventListener("wheel", e => {
    e.preventDefault();
    cam.tDist = Math.max(2.8, Math.min(11, cam.tDist * Math.exp(e.deltaY * 0.001)));
}, { passive: false });

// كيبورد: الأسهم لتحريك الروبوت، Space للمشي، R للـ Reset
window.addEventListener("keydown", e => {
    if (e.target && e.target.tagName === "INPUT") return;
    const mv = 0.08;
    switch (e.key) {
        case "ArrowLeft":  setVal("x", Math.max(-2.5, st.x - mv)); say("Move left / right"); break;
        case "ArrowRight": setVal("x", Math.min( 2.5, st.x + mv)); say("Move left / right"); break;
        case "ArrowUp":    setVal("z", Math.max(-2.5, st.z - mv)); say("Move fwd / back");   break;
        case "ArrowDown":  setVal("z", Math.min( 2.5, st.z + mv)); say("Move fwd / back");   break;
        case " ":          btn("btnWalk").click(); break;
        case "r": case "R": resetAll(); break;
        default: return;
    }
    e.preventDefault();
});


// =====================================
// 11. Render Loop
// =====================================

function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
}

let lastTime = performance.now();
let time = 0;

function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    time += dt;

    resize();

    // ---------- الحركة ----------
    const A = computeAnim(dt);

    // قيم الرسم النهائية = السلايدر + الحركة
    const P = {
        x: st.x, z: st.z, yaw: st.yaw,
        headTurn: st.headTurn + A.headTurn, headNod: st.headNod + A.headNod, headSize: st.headSize,
        lArm: st.lArm + A.lArm, rArm: st.rArm + A.rArm,
        lSwing: st.lSwing + A.lSwing, rSwing: st.rSwing + A.rSwing,
        lElbow: st.lElbow + A.lElbow, rElbow: st.rElbow + A.rElbow,
        lWave: A.lWave, rWave: A.rWave,
        lLeg: st.lLeg + A.lLeg, rLeg: st.rLeg + A.rLeg,
        lKnee: st.lKnee + A.lKnee, rKnee: st.rKnee + A.rKnee,
        twist: A.twist, lean: A.lean
    };

    // ---------- الكاميرا ----------
    if (actions.autoRotate) cam.tYaw += dt * 0.35;
    const k = 1 - Math.exp(-dt * 8);
    cam.yaw   += (cam.tYaw - cam.yaw) * k;
    cam.pitch += (cam.tPitch - cam.pitch) * k;
    cam.dist  += (cam.tDist - cam.dist) * k;

    camPos = [
        cam.target[0] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw),
        cam.target[1] + cam.dist * Math.sin(cam.pitch),
        cam.target[2] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw)
    ];
    const aspect = canvas.width / canvas.height;
    const proj = perspective(cam.fov, aspect, 0.1, 80);
    const view = lookAt(camPos, cam.target, [0, 1, 0]);
    viewProj = mul(proj, view);

    // ---------- الرسم ----------
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(BG[0], BG[1], BG[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    // 1) الأرضية
    gl.useProgram(floorP.prog);
    setAttribs(1);
    gl.bindBuffer(gl.ARRAY_BUFFER, floorBuf);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(floorP.u.uViewProj, false, viewProj);
    gl.uniform3fv(floorP.u.uCam, camPos);
    gl.uniform4f(floorP.u.uRobot, st.x + A.dx, st.z + A.dz, A.height, st.size);
    gl.uniform1f(floorP.u.uTime, time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // 2) الروبوت
    gl.useProgram(litP.prog);
    setAttribs(2);
    gl.uniformMatrix4fv(litP.u.uViewProj, false, viewProj);
    gl.uniform3fv(litP.u.uCam, camPos);
    glowList = [];
    drawRobot(P, A, time);

    // 3) الجسيمات والتوهج (Additive)
    gl.useProgram(pointP.prog);
    setAttribs(2);
    gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 16, 12);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);

    const pu = pointP.u;
    gl.uniformMatrix4fv(pu.uViewProj, false, viewProj);
    gl.uniform1f(pu.uTime, time);
    gl.uniform1f(pu.uPxScale, canvas.height / (2 * Math.tan(cam.fov / 2)));
    gl.uniform1f(pu.uMaxSize, MAX_POINT);

    gl.uniform1f(pu.uAnimate, 1);
    gl.uniform1f(pu.uSize, 0.035);
    gl.uniform3f(pu.uColor, 0.35, 0.85, 1.0);
    gl.uniform1f(pu.uAlpha, 0.7);
    gl.drawArrays(gl.POINTS, 0, PARTICLES);

    gl.uniform1f(pu.uAnimate, 0);
    glowList.forEach(g => {
        gl.uniform3fv(pu.uPos, g.p);
        gl.uniform3fv(pu.uColor, g.color);
        gl.uniform1f(pu.uSize, g.size * st.size);
        gl.uniform1f(pu.uAlpha, g.alpha);
        gl.drawArrays(gl.POINTS, 0, 1);
    });

    requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
