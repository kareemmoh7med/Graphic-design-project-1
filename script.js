// =====================================
// 1. Setup WebGL
// =====================================

// بنجيب الـ Canvas ونفعل WebGL
const canvas = document.getElementById("canvas");
const gl = canvas.getContext("webgl");

// =====================================
// 2. Vertex Shader
// =====================================

// بياخد إحداثيات كل نقطة ويطبق عليها Transformation Matrix (mat3)
const vertexShaderSource = `
attribute vec2 position;

uniform mat3 transform;

void main() {
    vec3 p = transform * vec3(position, 1.0);
    gl_Position = vec4(p.xy, 0.0, 1.0);
}
`;

// =====================================
// 3. Fragment Shader
// =====================================

// لون كل جزء بييجي من برّه (uniform) علشان كل جزء له لون مختلف
const fragmentShaderSource = `
precision mediump float;

uniform vec4 color;

void main() {
    gl_FragColor = color;
}
`;

// =====================================
// 4. Create Shader + Program
// =====================================

function createShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        console.error(gl.getShaderInfoLog(shader));
    }
    return shader;
}

const vs = createShader(gl.VERTEX_SHADER, vertexShaderSource);
const fs = createShader(gl.FRAGMENT_SHADER, fragmentShaderSource);

const program = gl.createProgram();
gl.attachShader(program, vs);
gl.attachShader(program, fs);
gl.linkProgram(program);
gl.useProgram(program);

// =====================================
// 5. Square = 2 Triangles (بدل المثلث)
// =====================================

// المربع متكوّن من مثلثين (6 نقط) ومركزه نقطة الأصل وطول ضلعه 1
const vertices = new Float32Array([
    // المثلث الأول
    -0.5, -0.5,
     0.5, -0.5,
     0.5,  0.5,
    // المثلث التاني
    -0.5, -0.5,
     0.5,  0.5,
    -0.5,  0.5
]);

const buffer = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);

const position = gl.getAttribLocation(program, "position");
gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
gl.enableVertexAttribArray(position);

const transformLocation = gl.getUniformLocation(program, "transform");
const colorLocation     = gl.getUniformLocation(program, "color");

// =====================================
// 6. Matrices (Lecture 2 & 3)
// =====================================

// المصفوفات هنا مكتوبة Row-major (زي المحاضرة) وبنحوّلها لـ Column-major قبل الإرسال

const IDENTITY = [1, 0, 0,
                  0, 1, 0,
                  0, 0, 1];

// Translation: [1 0 tx; 0 1 ty; 0 0 1]
function translation(tx, ty) {
    return [1, 0, tx,
            0, 1, ty,
            0, 0, 1];
}

// Scaling: [sx 0 0; 0 sy 0; 0 0 1]
function scaling(sx, sy) {
    return [sx, 0, 0,
            0, sy, 0,
            0,  0, 1];
}

// Rotation: [cos -sin 0; sin cos 0; 0 0 1]  (الزاوية بالدرجات، موجبة = عكس عقارب الساعة)
function rotation(deg) {
    const a = deg * Math.PI / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [c, -s, 0,
            s,  c, 0,
            0,  0, 1];
}

// ضرب مصفوفتين: C = A × B
function multiply(A, B) {
    const C = new Array(9);
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            C[r * 3 + c] = A[r * 3]     * B[c]
                         + A[r * 3 + 1] * B[3 + c]
                         + A[r * 3 + 2] * B[6 + c];
        }
    }
    return C;
}

// تحويل Row-major إلى Column-major الخاص بـ WebGL
function toWebGL(M) {
    return new Float32Array([
        M[0], M[3], M[6],
        M[1], M[4], M[7],
        M[2], M[5], M[8]
    ]);
}

// =====================================
// 7. Robot State (قيم الحركة)
// =====================================

// كل جزء له زاوية مستقلة (بالدرجات)
const initialState = {
    robotX:  0,     // موقع الروبوت كله (يمين / شمال)
    bob:     0,     // طلوع ونزول بسيط وقت المشي
    head:    0,     // الرأس يمين وشمال
    rArm:    0,     // الذراع اليمين (فوق / تحت)
    lArm:    0,     // الذراع الشمال
    rElbow:  0,     // الكوع اليمين
    lElbow:  0,     // الكوع الشمال
    rLeg:    0,     // الرجل اليمين
    lLeg:    0      // الرجل الشمال
};

let state = { ...initialState };

// حدود الحركة
const LIMITS = {
    head:   [-45, 45],
    rArm:   [0, 170],
    lArm:   [0, 170],
    rElbow: [0, 130],
    lElbow: [0, 130],
    rLeg:   [-45, 45],
    lLeg:   [-45, 45],
    robotX: [-0.55, 0.55]
};

const STEP = 5;          // زاوية كل ضغطة
const MOVE_STEP = 0.02;  // مسافة كل ضغطة

function clamp(v, range) {
    return Math.max(range[0], Math.min(range[1], v));
}

function change(name, amount) {
    state[name] = clamp(state[name] + amount, LIMITS[name]);
}

// =====================================
// 8. Draw Part (رسم جزء من الروبوت)
// =====================================

// الألوان
const COLORS = {
    body: [0.20, 0.55, 0.95, 1],
    head: [0.85, 0.88, 0.92, 1],
    eye:  [0.05, 0.10, 0.30, 1],
    arm:  [0.98, 0.60, 0.15, 1],
    fore: [0.95, 0.45, 0.10, 1],
    leg:  [0.20, 0.75, 0.40, 1]
};

// بيرسم مربع واحد: Scaling للحجم ثم Translation لمكان مركزه، وبعدين مصفوفة الأب
// matrix = مصفوفة المفصل (الأب × الحركة)
// cx, cy = مكان مركز المربع بالنسبة للمفصل
// w, h   = العرض والطول (Scaling)
function drawSquare(matrix, cx, cy, w, h, color) {
    const M = multiply(matrix, multiply(translation(cx, cy), scaling(w, h)));
    gl.uniformMatrix3fv(transformLocation, false, toWebGL(M));
    gl.uniform4fv(colorLocation, color);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
}

// =====================================
// 9. Draw Robot
// =====================================

function drawRobot() {

    // الروبوت كله: Translation يمين وشمال (وطلوع ونزول وقت المشي)
    const root = multiply(IDENTITY, translation(state.robotX, 0.05 + state.bob));

    // ---------- الجسم (Body) ----------
    drawSquare(root, 0, 0, 0.40, 0.50, COLORS.body);

    // ---------- الرأس (Head) ----------
    // مفصل الرقبة فوق الجسم، والرأس بيلف حواليه
    const neck = multiply(root, multiply(translation(0, 0.25), rotation(state.head)));
    drawSquare(neck, 0, 0.11, 0.26, 0.22, COLORS.head);

    // ---------- العينان (Eyes) ----------
    // بياخدوا نفس مصفوفة الرأس فبيتحركوا معاه
    drawSquare(neck, -0.06, 0.14, 0.05, 0.05, COLORS.eye);
    drawSquare(neck,  0.06, 0.14, 0.05, 0.05, COLORS.eye);

    // ---------- الذراع اليمين + الكوع ----------
    // الدوران بيبقى بزاوية موجبة (عكس عقارب الساعة) فالذراع بيطلع لبرّه وفوق
    const rShoulder = multiply(root, multiply(translation(0.25, 0.20), rotation(state.rArm)));
    drawSquare(rShoulder, 0, -0.10, 0.08, 0.20, COLORS.arm);

    // الكوع تابع للذراع (بيتحرك معاه) وله زاويته الخاصة
    const rElbow = multiply(rShoulder, multiply(translation(0, -0.20), rotation(state.rElbow)));
    drawSquare(rElbow, 0, -0.10, 0.07, 0.20, COLORS.fore);

    // ---------- الذراع الشمال + الكوع ----------
    // زاوية سالبة (مع عقارب الساعة) علشان الذراع الشمال يطلع لبرّه من ناحيته
    const lShoulder = multiply(root, multiply(translation(-0.25, 0.20), rotation(-state.lArm)));
    drawSquare(lShoulder, 0, -0.10, 0.08, 0.20, COLORS.arm);

    const lElbow = multiply(lShoulder, multiply(translation(0, -0.20), rotation(-state.lElbow)));
    drawSquare(lElbow, 0, -0.10, 0.07, 0.20, COLORS.fore);

    // ---------- الرجلان (Legs) ----------
    const rHip = multiply(root, multiply(translation(0.10, -0.25), rotation(state.rLeg)));
    drawSquare(rHip, 0, -0.15, 0.14, 0.30, COLORS.leg);

    const lHip = multiply(root, multiply(translation(-0.10, -0.25), rotation(state.lLeg)));
    drawSquare(lHip, 0, -0.15, 0.14, 0.30, COLORS.leg);
}

// =====================================
// 10. Draw Function
// =====================================

function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);

    // لون الخلفية أزرق غامق
    gl.clearColor(0.05, 0.10, 0.30, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    drawRobot();
}

// =====================================
// 11. Walk / Stop
// =====================================

let walking = false;
let walkTime = 0;
let walkDirection = 1;    // 1 = يمين ، -1 = شمال

function animate() {
    if (walking) {
        walkTime += 0.12;
        const swing = Math.sin(walkTime);

        // الرجلين والدراعين بيتحركوا عكس بعض
        state.rLeg =  30 * swing;
        state.lLeg = -30 * swing;
        state.rArm = 25 + 25 * -swing;
        state.lArm = 25 + 25 *  swing;
        state.rElbow = 20;
        state.lElbow = 20;

        // طلوع ونزول بسيط مع كل خطوة
        state.bob = 0.012 * Math.abs(Math.cos(walkTime));

        // الروبوت بيمشي، ولو وصل لحافة الشاشة بيرجع
        state.robotX += 0.006 * walkDirection;
        if (state.robotX > LIMITS.robotX[1]) { state.robotX = LIMITS.robotX[1]; walkDirection = -1; }
        if (state.robotX < LIMITS.robotX[0]) { state.robotX = LIMITS.robotX[0]; walkDirection = 1; }
    }
    draw();
    requestAnimationFrame(animate);
}

const walkBtn = document.getElementById("walkBtn");

walkBtn.addEventListener("click", () => {
    walking = !walking;
    walkBtn.textContent = walking ? "Stop" : "Walk";
    walkBtn.classList.toggle("on", walking);
});

// =====================================
// 12. Reset
// =====================================

function resetRobot() {
    walking = false;
    walkTime = 0;
    walkDirection = 1;
    walkBtn.textContent = "Walk";
    walkBtn.classList.remove("on");
    state = { ...initialState };
    draw();
}

document.getElementById("resetBtn").addEventListener("click", resetRobot);

// =====================================
// 13. Buttons (كل زرار بينفذ حركة)
// =====================================

const actions = {
    headLeft:       () => change("head", STEP),
    headRight:      () => change("head", -STEP),

    rArmUp:         () => change("rArm", STEP),
    rArmDown:       () => change("rArm", -STEP),
    rElbowBend:     () => change("rElbow", STEP),
    rElbowStraight: () => change("rElbow", -STEP),

    lArmUp:         () => change("lArm", STEP),
    lArmDown:       () => change("lArm", -STEP),
    lElbowBend:     () => change("lElbow", STEP),
    lElbowStraight: () => change("lElbow", -STEP),

    rLegFwd:        () => change("rLeg", STEP),
    rLegBack:       () => change("rLeg", -STEP),
    lLegFwd:        () => change("lLeg", STEP),
    lLegBack:       () => change("lLeg", -STEP),

    moveLeft:       () => change("robotX", -MOVE_STEP),
    moveRight:      () => change("robotX", MOVE_STEP)
};

// الضغط المستمر على الزرار بيكرر الحركة
document.querySelectorAll("button[data-act]").forEach(btn => {
    const act = actions[btn.dataset.act];
    let timer = null;

    const stop = () => { clearInterval(timer); timer = null; };

    btn.addEventListener("pointerdown", () => {
        act();
        stop();
        timer = setInterval(act, 60);
    });
    btn.addEventListener("pointerup", stop);
    btn.addEventListener("pointerleave", stop);
    btn.addEventListener("pointercancel", stop);
});

// رسم الروبوت أول ما الصفحة تفتح
animate();
