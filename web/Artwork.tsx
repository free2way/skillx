import React from "react";
import {
  BookOpen,
  Boxes,
  BrainCircuit,
  Braces,
  Bug,
  FileCode2,
  GitBranch,
  GitPullRequest,
  Globe,
  Layers3,
  ListChecks,
  Mic,
  PencilRuler,
  Radar,
  ScanEye,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  Workflow,
  Wrench,
  Zap,
} from "lucide-react";

export function HeroArt({ type }: { type: number }) {
  const [dark, mid, high, light, edge] = [
    ["#00664e", "#03b07e", "#91ffd2", "#ebfff3", "#219573"],
    ["#304088", "#5a79f1", "#bcd6ff", "#f7faff", "#607cdb"],
    ["#5b3594", "#8860db", "#e3c4ff", "#fcf4ff", "#9060cd"],
  ][type];
  return (
    <svg className="art" aria-hidden viewBox="0 0 520 230" fill="none">
      <defs>
        <linearGradient id="side">
          <stop stopColor={dark} />
          <stop offset=".44" stopColor={mid} />
          <stop offset=".5" stopColor={high} />
          <stop offset=".6" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id="face" x1="0" x2=".93" y2="1">
          <stop stopColor={light} />
          <stop offset=".42" stopColor={high} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
        <linearGradient id="glass" x2=".7" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".48" stopColor={light} />
          <stop offset="1" stopColor={high} />
        </linearGradient>
        <linearGradient id="floor" x2="1" y2=".6">
          <stop stopColor={mid} stopOpacity="0" />
          <stop offset=".48" stopColor={mid} stopOpacity=".28" />
          <stop offset="1" stopColor={mid} stopOpacity=".62" />
        </linearGradient>
        <pattern id="mesh" width="84" height="44" patternUnits="userSpaceOnUse">
          <path
            d="M0 0L84 44M0 44L84 0"
            stroke={edge}
            strokeWidth=".7"
            opacity=".32"
          />
        </pattern>
        <linearGradient id="fade">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".35" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity=".66" />
        </linearGradient>
        <mask id="mesh-fade">
          <rect width="550" height="240" fill="url(#fade)" />
        </mask>
        <filter id="blur" x="-60%" width="220%" y="-100%" height="300%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
        <path
          id="tile"
          d="M-101 -6 Q-113 0 -101 6 L-12 51 Q0 57 12 51 L101 6 Q113 0 101 -6 L12 -51 Q0 -57 -12 -51Z"
        />
        <path
          id="rim"
          d="M-107 0 L-107 11 Q-107 14 -101 17 L-12 62 Q0 68 12 62 L101 17 Q107 14 107 11 V0 L0 51Z"
        />
        <g id="cube" strokeLinejoin="round" stroke="#fff" strokeWidth=".65">
          <path d="M0 0l18-9 18 9-18 10z" fill="url(#glass)" />
          <path d="M0 0v21l18 10V10z" fill="url(#face)" />
          <path d="M36 0v21L18 31V10Z" fill="url(#side)" />
        </g>
      </defs>
      <g mask="url(#mesh-fade)">
        <rect width="520" height="230" fill="url(#mesh)" />
        <path
          d="M0 65l120 62 57-30 116 58 172-91 55 29M10 222l164-86 100 53 165-86 84 42"
          stroke={edge}
          strokeWidth="1"
          strokeDasharray="4 4"
          opacity=".65"
        />
        <path
          d="M160 157l108 55a24 24 0 0 0 24 0l114-59-125-67Z"
          fill="url(#floor)"
        />
        {[
          [116, 83],
          [158, 125],
          [423, 77],
          [450, 146],
          [212, 47],
          [108, 171],
          [391, 187],
        ].map(([x, y], i) => (
          <path
            key={i}
            d={`M${x - 4} ${y}h8m-4 -4v8`}
            stroke={edge}
            opacity=".7"
            strokeWidth="1.5"
          />
        ))}
      </g>
      <g transform="translate(277,0)">
        <use
          href="#tile"
          transform="translate(10,166) scale(1.02)"
          fill={dark}
          opacity=".28"
          filter="url(#blur)"
        />
        {[143, 108, 73].map((y, i) => (
          <g key={i} transform={"translate(0," + y + ")"}>
            <use href="#rim" fill="url(#side)" opacity={i === 2 ? 0.78 : 1} />
            <use
              href="#tile"
              transform="translate(0 11)"
              stroke={dark}
              opacity=".33"
            />
            <use
              href="#tile"
              fill={i === 2 ? "url(#glass)" : "url(#face)"}
              stroke="#fff"
              strokeWidth="1.5"
            />
            <use
              href="#tile"
              transform="scale(.935)"
              stroke={i === 2 ? mid : "#fff"}
              strokeWidth=".9"
              opacity=".55"
            />
            {i !== 2 && (
              <use
                href="#tile"
                transform="translate(0 -4) scale(.83)"
                fill={dark}
                opacity=".58"
                filter="url(#blur)"
              />
            )}
            <path
              d="M-82 18v7M-76 21v7M-70 24v7M64 31l21-11"
              stroke="white"
              opacity=".72"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>
        ))}
        <g transform="translate(0 71) scale(1 .58) rotate(-30)" fill={dark}>
          <path d="M-44 -34H-17L4 0 -17 34H-44L-23 0Z" fill={mid} />
          <path d="M44 -34H17L-4 0 17 34H44L23 0Z" />
        </g>
      </g>
      <use href="#cube" transform="translate(103,115) scale(.82)" />
      <use href="#cube" transform="translate(399,44) scale(1.02)" />
      <use href="#cube" transform="translate(414,165) scale(.55)" />
      <use href="#cube" transform="translate(166,42) scale(.39)" />
      <g fill={mid}>
        {[
          [132, 61],
          [392, 111],
          [192, 190],
          [468, 107],
          [74, 152],
          [354, 38],
        ].map(([x, y], i) => (
          <circle cx={x} cy={y} r={2.2} key={i} />
        ))}
      </g>
    </svg>
  );
}

export function Tile({ name, plugin }: { name: string; plugin: string }) {
  if (name === "build-figma")
    return (
      <span className="tile figma">
        <svg width="22" height="31" viewBox="0 0 20 30">
          <path fill="#f24e1e" d="M10 0H5a5 5 0 0 0 0 10h5" />
          <path fill="#ff7262" d="M10 0h5a5 5 0 0 1 0 10h-5" />
          <circle fill="#1abcfe" cx="15" cy="15" r="5" />
          <path fill="#a259ff" d="M10 10H5a5 5 0 0 0 0 10h5" />
          <path fill="#0acf83" d="M10 20H5a5 5 0 1 0 5 5" />
        </svg>
      </span>
    );
  if (["google-docs", "google-sheets", "google-slides"].includes(name))
    return (
      <span className="tile paper" data-kind={name}>
        <svg width="26" height="30" viewBox="0 0 26 32">
          <path
            fill="currentColor"
            d="M4 0h12l9 9v20q0 3-3 3H4q-3 0-3-3V3q0-3 3-3"
          />
          <path fill="white" opacity=".45" d="M16 0v7q0 2 2 2h7" />
          <path
            d={
              name === "google-sheets"
                ? "M6 14h14v10H6zM6 19h14M13 14v10"
                : name === "google-docs"
                  ? "M6 15H20M6 19H20M6 23H16"
                  : "M6 13H20V24H6z"
            }
            fill="none"
            stroke="#fff"
            strokeWidth="1.6"
          />
        </svg>
      </span>
    );
  const choices = [
    Braces,
    ScanEye,
    Boxes,
    ListChecks,
    Workflow,
    SquareTerminal,
    PencilRuler,
    FileCode2,
    Sparkles,
    BrainCircuit,
    Wrench,
    Layers3,
    Radar,
  ];
  const idx = Array.from(name).reduce((a, c) => a + c.charCodeAt(0), 0);
  const chosen: Record<string, [typeof Braces, number]> = {
    "fix-ci": [GitBranch, 0],
    architect: [Boxes, 1],
    tdd: [Bug, 3],
    "poteto-mode": [Layers3, 2],
    deslop: [Sparkles, 1],
    interrogate: [ShieldCheck, 2],
    orchestrate: [Workflow, 4],
    "create-learning-path": [BookOpen, 5],
    "get-pr-comments": [GitPullRequest, 3],
    "control-cli": [SquareTerminal, 6],
    swarm: [Workflow, 0],
    "ralph-loop": [Zap, 5],
  };
  const [Icon, tone] =
    chosen[name] ??
    (plugin === "grok-voice"
      ? [Mic, 4]
      : name.startsWith("google-")
        ? [Globe, 1]
        : [choices[idx % choices.length], idx % 7]);
  return (
    <span className={"tile t" + tone}>
      <Icon size={25} strokeWidth={2.05} />
    </span>
  );
}
