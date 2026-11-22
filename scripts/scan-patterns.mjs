// Lumiverse's static scan of a backend bundle, as regexes (copied from its src/spindle/manager.service.ts).
export const SCAN = [   // regexes copied from Lumiverse src/spindle/manager.service.ts (detectDangerousBackendCapabilities)
    /(?:from\s*["'`](?:node:)?fs(?:\/promises)?["'`]|require\s*\(\s*["'`](?:node:)?fs(?:\/promises)?["'`]\s*\)|import\s*\(\s*["'`](?:node:)?fs(?:\/promises)?["'`]\s*\))/,
    /(?:from\s*["'`](?:node:)?child_process["'`]|require\s*\(\s*["'`](?:node:)?child_process["'`]\s*\))/,
    /(?:from\s*["'`](?:node:)?(?:net|tls|dgram|http|https)["'`]|require\s*\(\s*["'`](?:node:)?(?:net|tls|dgram|http|https)["'`]\s*\))/,
    /(?:from\s*["'`](?:node:)?(?:worker_threads|cluster)["'`]|require\s*\(\s*["'`](?:node:)?(?:worker_threads|cluster)["'`]\s*\))/,
    /\bBun\.(?:file|write|spawn|spawnSync|serve|connect|listen)\b/,
    /\bprocess\.(?:env|exit|kill|chdir|dlopen)\b/,
    /(?<![.\w$])fetch\s*(?:\?\.\s*)?\(|\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*fetch\b|(?<![.\w$])fetch\s*\.\s*(?:call|apply|bind)\s*\(/,
    /\beval\s*\(|\bFunction\s*\(/,
    /\bBuffer\.from\s*\([^)]*["'`]base64["'`]/,
];
