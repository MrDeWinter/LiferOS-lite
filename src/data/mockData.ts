import { DocumentNote, ProjectTask, AgentRoster, SkillCapability, Notebook } from '../types';

export const INITIAL_NOTEBOOKS: Notebook[] = [
  { id: 'nb-citadel', name: 'Citadel Architecture', icon: '🏛️' },
  { id: 'nb-intel', name: 'Intelligence Ops', icon: '🌐' }
];

export const INITIAL_SKILLS: SkillCapability[] = [
  {
    id: 'archify',
    name: 'Archify',
    category: 'Diagramming',
    repo: 'tt-a1i/archify',
    githubUrl: 'https://github.com/tt-a1i/archify',
    version: 'v1.4.0',
    status: 'active',
    description: 'Generates interactive, verifiable system and architecture diagrams from codebases.',
    integratedInWing: 'workspace'
  },
  {
    id: 'openmaic',
    name: 'OpenMAIC',
    category: 'Education',
    repo: 'THU-MAIC/OpenMAIC',
    githubUrl: 'https://github.com/THU-MAIC/OpenMAIC',
    version: 'v0.9.2',
    status: 'active',
    description: 'Multi-agent interactive classroom converting topics into interactive courses with simulated classmates.',
    integratedInWing: 'academy'
  },
  {
    id: 'minimind',
    name: 'MiniMind',
    category: 'LLM Core',
    repo: 'jingyaogong/minimind',
    githubUrl: 'https://github.com/jingyaogong/minimind',
    version: 'v2.1.0',
    status: 'active',
    description: 'Ultra-lightweight edge LLM trainable from scratch in 2 hours for local offline inference.',
    integratedInWing: 'company'
  },
  {
    id: 'timesfm',
    name: 'TimesFM',
    category: 'Forecasting',
    repo: 'google-research/timesfm',
    githubUrl: 'https://github.com/google-research/timesfm',
    version: 'v1.1.0',
    status: 'active',
    description: 'Google Research zero-shot time-series forecasting foundation model for market and biometric trends.',
    integratedInWing: 'intelligence'
  },
  {
    id: 'hindsight',
    name: 'Hindsight',
    category: 'Memory',
    repo: 'vectorize-io/hindsight',
    githubUrl: 'https://github.com/vectorize-io/hindsight',
    version: 'v2.0.3',
    status: 'active',
    description: 'Agent long-term memory engine retaining episodic insights, mental models, and reflections.',
    integratedInWing: 'company'
  },
  {
    id: 'no-ai-slop',
    name: 'no-ai-slop',
    category: 'Writing',
    repo: 'petergyang/no-ai-slop',
    githubUrl: 'https://github.com/petergyang/no-ai-slop',
    version: 'v1.2.0',
    status: 'active',
    description: 'Cleans 20+ patterns of AI slop and cliché throat-clearing while preserving genuine voice.',
    integratedInWing: 'workspace'
  },
  {
    id: 'compai-crm',
    name: 'Comp AI CRM',
    category: 'CRM',
    repo: 'trycompai/crm',
    githubUrl: 'https://github.com/trycompai/crm',
    version: 'v0.8.5',
    status: 'active',
    description: 'Agentic-first CRM operating in a verified-fact sandbox for relationship intelligence.',
    integratedInWing: 'company'
  },
  {
    id: 'video-use',
    name: 'Video Use',
    category: 'Media',
    repo: 'browser-use/video-use',
    githubUrl: 'https://github.com/browser-use/video-use',
    version: 'v0.7.0',
    status: 'active',
    description: 'Agentic automated video editing, silence cutting, and screen recordings.',
    integratedInWing: 'automation'
  },
  {
    id: 'skillspector',
    name: 'SkillSpector',
    category: 'Security',
    repo: 'NVIDIA/SkillSpector',
    githubUrl: 'https://github.com/NVIDIA/SkillSpector',
    version: 'v1.0.0',
    status: 'active',
    description: 'NVIDIA AI skill security auditor scanning agent tools and workflows for injection and supply chain risks.',
    integratedInWing: 'automation'
  }
];

export const INITIAL_DOCUMENTS: DocumentNote[] = [
  {
    id: 'doc-1',
    title: 'LiferOS Master Architecture Specification',
    category: 'Architecture',
    updatedAt: '2026-09-19',
    tags: ['Phase1', 'Citadel', '12-Repos'],
    icon: '🛡️',
    notebookId: 'nb-citadel',
    modules: ['dashboard', 'kanban', 'archify'],
    slopScore: 98,
    content: `<h1>LiferOS Architecture Specification</h1><p>LiferOS operates as a unified Command Center with 3 Core Platform Repos and 9 Earmarked Capability Repos.</p><ul><li><p><strong>Core Platform</strong>: Activepieces Automation Studio, Paperclip (The Business), and Odin 3D spatial intelligence.</p></li><li><p><strong>Skills Integrated</strong>: Archify (diagrams), OpenMAIC (classroom), MiniMind (edge LLM), TimesFM (time-series forecasting), Hindsight (memory), no-ai-slop (writing), Comp AI CRM, Video Use, and SkillSpector (security).</p></li></ul><h2>Operational Objectives for Phase 1</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>Integrate a real-time visual automation workflow canvas (Activepieces)</p></li><li data-type="taskItem" data-checked="true"><p>Launch Odin with a 3D photorealistic globe &amp; ADS-B telemetry</p></li><li data-type="taskItem" data-checked="false"><p>Build out real spreadsheet and slide-deck canvases</p></li></ul><blockquote><p>Modular, composable services over one giant monolith. Keep compute costs low via on-demand dev environments.</p></blockquote>`
  },
  {
    id: 'doc-2',
    title: 'Hermes Agent World Monitor Protocol',
    category: 'Intelligence',
    updatedAt: '2026-09-19',
    tags: ['Agents', 'Hermes', 'Odin'],
    notebookId: 'nb-intel',
    icon: '🦅',
    modules: [],
    slopScore: 95,
    content: `<h1>Hermes Agent Spatial Protocol</h1><p>Hermes links directly into Odin telemetry (ADS-B, AIS, satellite orbital vectors) to generate real-time global risk briefs and personal mission context.</p>`
  },
  {
    id: 'doc-3',
    title: 'Citadel Repo Investment Tracker',
    category: 'Architecture',
    updatedAt: '2026-09-21',
    tags: ['Budget', 'Citadel'],
    notebookId: 'nb-citadel',
    icon: '📊',
    kind: 'sheet',
    modules: [],
    content: '',
    sheetData: {
      rows: 10,
      cols: 6,
      cells: {
        A1: 'Repo', B1: 'Monthly Cost ($)', C1: 'Priority (1-10)', D1: 'Weighted',
        A2: 'Paperclip (The Business)', B2: '40', C2: '9', D2: '=B2*C2',
        A3: 'Activepieces Automation', B3: '25', C3: '8', D3: '=B3*C3',
        A4: "Odin (Spatial Intel)", B4: '60', C4: '10', D4: '=B4*C4',
        A5: 'Archify', B5: '15', C5: '6', D5: '=B5*C5',
        A6: 'Total', B6: '=SUM(B2:B5)', D6: '=SUM(D2:D5)'
      }
    }
  }
];

export const INITIAL_PROJECT_TASKS: ProjectTask[] = [
  {
    id: 't1',
    title: 'Embed Odin Photorealistic 3D Globe',
    status: 'in_progress',
    priority: 'critical',
    wing: 'intelligence'
  },
  {
    id: 't2',
    title: 'Integrate Archify Verifiable Diagram Engine into Docs',
    status: 'done',
    priority: 'high',
    wing: 'workspace'
  },
  {
    id: 't3',
    title: 'Wire SkillSpector Security Scanner to Automation Flows',
    status: 'review',
    priority: 'high',
    wing: 'automation'
  },
  {
    id: 't4',
    title: 'Deploy OpenMAIC Multi-Agent Classroom to Academy',
    status: 'in_progress',
    priority: 'medium',
    wing: 'academy'
  }
];

export const INITIAL_AGENTS: AgentRoster[] = [
  {
    id: 'agent-1',
    name: 'Architect',
    role: 'Architect',
    avatar: '📐',
    status: 'idle',
    description: 'Translates memory and project specs into structural blueprints backed by Hindsight memory.',
    lastAction: 'Mapped Citadel 12-repo structural topology.',
    completedTasks: 42,
    memoryEntriesCount: 384
  },
  {
    id: 'agent-2',
    name: 'Director',
    role: 'Director',
    avatar: '🎬',
    status: 'standby',
    description: 'Orchestrates project tasks, deadlines, and multi-user workflow priorities.',
    lastAction: 'Assigned the Odin tasks.',
    completedTasks: 78,
    memoryEntriesCount: 512
  },
  {
    id: 'agent-3',
    name: 'Hermes',
    role: 'Hermes',
    avatar: '🌐',
    status: 'analyzing',
    description: 'Scrapes global 3D spatial signals, news feeds, and synthesizes executive briefings.',
    lastAction: 'Processed 14,280 flight vectors and seismic feeds.',
    completedTasks: 134,
    memoryEntriesCount: 1024
  },
  {
    id: 'agent-4',
    name: 'Builder',
    role: 'Builder',
    avatar: '⚡',
    status: 'executing',
    description: 'Executes technical code edits, builds bundles, and verifies skill sandbox safety with SkillSpector.',
    lastAction: 'Compiled Citadel Next.js/Vite bundle.',
    completedTasks: 95,
    memoryEntriesCount: 256
  }
];

