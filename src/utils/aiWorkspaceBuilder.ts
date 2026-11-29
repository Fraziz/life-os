import type { AISettings, GoalHorizon, GoalPriority, TaskPriority } from '@/types';
import { executeOptionalAICall } from './aiEngine';
import type { RoutineBlock } from './dailyRoutineReminder';

export interface ProposedRoutineBlock {
  timeRange: string;
  title: string;
  steps: string[];
}

export interface ProposedDream {
  title: string;
  whyItMatters: string;
  description?: string;
}

export interface ProposedGoal {
  title: string;
  why: string;
  description?: string;
  horizon?: GoalHorizon;
  priority?: GoalPriority;
}

export interface ProposedTask {
  title: string;
  description?: string;
  priority?: TaskPriority;
  estimatedDuration?: number;
  dueToday?: boolean;
  subtasks?: string[];
}

export interface WorkspaceCreationPlan {
  routineMode?: 'replace' | 'append';
  routineBlocks?: ProposedRoutineBlock[];
  dreams?: ProposedDream[];
  goals?: ProposedGoal[];
  tasks?: ProposedTask[];
}

export interface AppliedWorkspaceSummary {
  routineCount: number;
  routineMode: 'replace' | 'append';
  dreamTitles: string[];
  goalTitles: string[];
  taskTitles: string[];
  previousRoutineBlocks?: RoutineBlock[];
  createdDreamIds: string[];
  createdGoalIds: string[];
  createdTaskIds: string[];
  undone?: boolean;
}

const ACTION_OPEN_TAG = '<WORKSPACE_ACTIONS>';
const ACTION_CLOSE_TAG = '</WORKSPACE_ACTIONS>';

export function hasPlanItems(plan: WorkspaceCreationPlan | null | undefined): boolean {
  if (!plan) return false;
  return Boolean(
    (Array.isArray(plan.routineBlocks) && plan.routineBlocks.length > 0) ||
      (Array.isArray(plan.dreams) && plan.dreams.length > 0) ||
      (Array.isArray(plan.goals) && plan.goals.length > 0) ||
      (Array.isArray(plan.tasks) && plan.tasks.length > 0)
  );
}

/**
 * Detects whether a user message asks the assistant to create/set up/add
 * a routine, schedule, task, goal, or dream in their workspace.
 */
export function hasWorkspaceCreationIntent(message: string): boolean {
  const q = message.trim().toLowerCase();
  if (!q) return false;

  const actionVerb =
    /\b(create|make|build|generate|set\s*up|setup|add|design|craft|write|turn|give\s+me|plan\s+my)\b/.test(
      q
    );
  const entityNoun =
    /\b(routine|daily\s+routine|morning\s+routine|night\s+routine|evening\s+routine|schedule|timetable|task|tasks|todo|to-do|goal|goals|dream|dreams|vision)\b/.test(
      q
    );

  if (actionVerb && entityNoun) return true;
  if (/\bmy\s+dream\s+is\b/.test(q) && /\b(help|plan|routine|task|goal|start)\b/.test(q)) {
    return true;
  }
  if (/\bi\s+want\s+(a\s+)?(daily\s+)?routine\b/.test(q)) return true;
  return false;
}

/**
 * Extracts and strips `<WORKSPACE_ACTIONS>{...}</WORKSPACE_ACTIONS>` from an AI reply.
 */
export function extractWorkspaceActionsFromReply(rawText: string): {
  cleanReply: string;
  plan: WorkspaceCreationPlan | null;
} {
  const openIdx = rawText.indexOf(ACTION_OPEN_TAG);
  const closeIdx = rawText.indexOf(ACTION_CLOSE_TAG);

  if (openIdx !== -1 && closeIdx !== -1 && closeIdx > openIdx) {
    const inside = rawText
      .slice(openIdx + ACTION_OPEN_TAG.length, closeIdx)
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();
    const cleanReply = (
      rawText.slice(0, openIdx) + rawText.slice(closeIdx + ACTION_CLOSE_TAG.length)
    ).trim();

    try {
      const jsonMatch = inside.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as WorkspaceCreationPlan;
        if (hasPlanItems(parsed)) {
          return { cleanReply, plan: sanitizeCreationPlan(parsed) };
        }
      }
    } catch {
      // Ignore malformed JSON inside tags and keep cleanReply
    }
    return { cleanReply, plan: null };
  }

  return { cleanReply: rawText.trim(), plan: null };
}

export function sanitizeCreationPlan(raw: WorkspaceCreationPlan): WorkspaceCreationPlan {
  const routineMode: 'replace' | 'append' = raw.routineMode === 'append' ? 'append' : 'replace';

  const routineBlocks: ProposedRoutineBlock[] = Array.isArray(raw.routineBlocks)
    ? raw.routineBlocks
        .filter((b) => b && typeof b.title === 'string' && b.title.trim().length > 0)
        .slice(0, 12)
        .map((b) => ({
          timeRange: normalizeTimeRangeLabel(String(b.timeRange || '8:00 – 9:00 AM')),
          title: b.title.trim(),
          steps: Array.isArray(b.steps)
            ? b.steps
                .map((s) => String(s || '').trim())
                .filter(Boolean)
                .slice(0, 5)
            : ['Focus on one clear step at a time'],
        }))
    : [];

  const dreams: ProposedDream[] = Array.isArray(raw.dreams)
    ? raw.dreams
        .filter((d) => d && typeof d.title === 'string' && d.title.trim().length > 0)
        .slice(0, 3)
        .map((d) => ({
          title: d.title.trim(),
          whyItMatters:
            typeof d.whyItMatters === 'string' && d.whyItMatters.trim()
              ? d.whyItMatters.trim()
              : 'Long-term personal fulfillment and growth.',
          ...(d.description ? { description: String(d.description).trim() } : {}),
        }))
    : [];

  const validHorizons: GoalHorizon[] = ['90-day', 'monthly', 'yearly', 'long-term', 'custom'];
  const validGoalPriorities: GoalPriority[] = ['urgent', 'high', 'medium', 'low'];

  const goals: ProposedGoal[] = Array.isArray(raw.goals)
    ? raw.goals
        .filter((g) => g && typeof g.title === 'string' && g.title.trim().length > 0)
        .slice(0, 4)
        .map((g) => ({
          title: g.title.trim(),
          why:
            typeof g.why === 'string' && g.why.trim()
              ? g.why.trim()
              : 'Build consistent momentum toward long-term vision.',
          ...(g.description ? { description: String(g.description).trim() } : {}),
          horizon: validHorizons.includes(g.horizon as GoalHorizon)
            ? (g.horizon as GoalHorizon)
            : '90-day',
          priority: validGoalPriorities.includes(g.priority as GoalPriority)
            ? (g.priority as GoalPriority)
            : 'high',
        }))
    : [];

  const validTaskPriorities: TaskPriority[] = ['urgent', 'high', 'medium', 'low'];
  const tasks: ProposedTask[] = Array.isArray(raw.tasks)
    ? raw.tasks
        .filter((t) => t && typeof t.title === 'string' && t.title.trim().length > 0)
        .slice(0, 8)
        .map((t) => ({
          title: t.title.trim(),
          ...(t.description ? { description: String(t.description).trim() } : {}),
          priority: validTaskPriorities.includes(t.priority as TaskPriority)
            ? (t.priority as TaskPriority)
            : 'high',
          estimatedDuration:
            typeof t.estimatedDuration === 'number' && t.estimatedDuration >= 5
              ? Math.min(180, Math.round(t.estimatedDuration))
              : 25,
          dueToday: t.dueToday !== false,
          subtasks: Array.isArray(t.subtasks)
            ? t.subtasks
                .map((s) => String(s || '').trim())
                .filter(Boolean)
                .slice(0, 5)
            : [],
        }))
    : [];

  return { routineMode, routineBlocks, dreams, goals, tasks };
}

function formatClock12(totalMinutes: number): string {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h24 = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function formatWindow(startMin: number, endMin: number): string {
  const s = formatClock12(startMin);
  const e = formatClock12(endMin);
  const sMer = s.slice(-2);
  const eMer = e.slice(-2);
  if (sMer === eMer) {
    return `${s.slice(0, -3)} – ${e}`;
  }
  return `${s} – ${e}`;
}

function normalizeTimeRangeLabel(label: string): string {
  return label.replace(/\s*-\s*/g, ' – ').replace(/\s+/g, ' ').trim();
}

function parseWakeMinute(text: string): number {
  const wakeMatch = text.match(
    /\b(?:wake(?:\s*up)?|start(?:ing)?|begin(?:ning)?|from)\s*(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i
  );
  if (wakeMatch) {
    let hr = parseInt(wakeMatch[1], 10);
    const min = wakeMatch[2] ? parseInt(wakeMatch[2], 10) : 0;
    const mer = (wakeMatch[3] || 'am').toLowerCase();
    if (mer === 'pm' && hr < 12) hr += 12;
    if (mer === 'am' && hr === 12) hr = 0;
    if (hr >= 4 && hr <= 12) return hr * 60 + min;
  }
  return 7 * 60;
}

/**
 * Intelligent offline/fallback generator so users always get tailored routines,
 * dreams, goals, and tasks even when AI keys are offline or in Local Mode.
 */
export function buildFallbackCreationPlan(
  userPrompt: string,
  options?: { forceRoutine?: boolean; includeDreamGoalTasks?: boolean }
): { reply: string; plan: WorkspaceCreationPlan } {
  const q = userPrompt.toLowerCase();
  const wantsRoutine =
    Boolean(options?.forceRoutine) ||
    /\b(routine|schedule|daily|morning|evening|wake|block|blocks|day\s+plan)\b/.test(q);
  const wantsDream =
    Boolean(options?.includeDreamGoalTasks) || /\b(dream|dreams|vision|ambition)\b/.test(q);
  const wantsGoal =
    Boolean(options?.includeDreamGoalTasks) || /\b(goal|goals|90-day|milestone|quarter)\b/.test(q);
  const wantsTasks =
    Boolean(options?.includeDreamGoalTasks) ||
    /\b(task|tasks|todo|to-do|steps|action)\b/.test(q) ||
    (!wantsRoutine && !wantsDream && !wantsGoal);

  // Detect primary user themes
  const hasEnglish = /\b(english|grammar|speaking|language|vocabulary|svo)\b/.test(q);
  const hasFitness = /\b(workout|exercise|gym|fitness|run|running|walk|pull[\s-]*ups|cardio|health)\b/.test(q);
  const hasGameDev = /\b(game|unity|godot|unreal|2d|3d|prototype|indie)\b/.test(q);
  const hasCoding = /\b(code|coding|program|programming|software|web|app|dev|react|python)\b/.test(q);
  const hasStudy = /\b(study|read|reading|book|books|school|exam|class|course|learn)\b/.test(q);
  const hasBusiness = /\b(business|startup|client|freelance|work|sales|money|income|career)\b/.test(q);
  const hasCreative = /\b(art|design|draw|blender|music|video|write|writing|content)\b/.test(q);

  let coreThemeTitle = 'Personal Mastery & Deep Focus';
  if (hasGameDev) coreThemeTitle = 'Build & Ship an Original Game';
  else if (hasCoding) coreThemeTitle = 'Software Engineering & Project Mastery';
  else if (hasBusiness) coreThemeTitle = 'Build an Independent Creative Business';
  else if (hasEnglish && hasStudy) coreThemeTitle = 'Fluent Communication & Academic Excellence';
  else if (hasEnglish) coreThemeTitle = 'Confident Conversational & Professional English';
  else if (hasCreative) coreThemeTitle = 'Creative Craft & Portfolio Growth';
  else if (hasFitness) coreThemeTitle = 'Peak Strength, Energy & Discipline';
  else if (hasStudy) coreThemeTitle = 'Consistent Study & Deep Comprehension';

  const plan: WorkspaceCreationPlan = {
    routineMode: /\b(add\s+a\s+block|append)\b/.test(q) ? 'append' : 'replace',
    routineBlocks: [],
    dreams: [],
    goals: [],
    tasks: [],
  };

  if (wantsRoutine) {
    let cursor = parseWakeMinute(userPrompt);
    const blocks: ProposedRoutineBlock[] = [];

    const pushBlock = (durationMin: number, title: string, steps: string[]) => {
      const end = cursor + durationMin;
      blocks.push({
        timeRange: formatWindow(cursor, end),
        title,
        steps,
      });
      cursor = end;
    };

    pushBlock(60, 'Morning Reset & Hydration', [
      'Make bed, drink water, and get natural light',
      'Eat a calm breakfast without phone scrolling',
      'Review today’s #1 priority in 2 minutes',
    ]);

    if (hasFitness) {
      pushBlock(60, 'Workout & Mobility', [
        '5-minute warm-up and joint mobility',
        'Strength or cardio session at steady pace',
        'Stretch and hydrate before work',
      ]);
    } else {
      pushBlock(45, 'Movement & Energy Warm-Up', [
        '15-minute brisk walk or light bodyweight movement',
        'Stretch shoulders and back',
        'Prepare clean desk and water',
      ]);
    }

    if (hasEnglish) {
      pushBlock(60, 'English & Language Practice', [
        'Read one short passage out loud (15m)',
        'Practice sentence structure and active vocabulary (25m)',
        'Write 3 clear summary sentences in your own words',
      ]);
    } else if (hasStudy) {
      pushBlock(60, 'Focused Study & Reading', [
        'Read or watch one core lesson without distractions',
        'Capture 3 concise takeaways in Books & Lessons',
        'Test recall on one key concept',
      ]);
    }

    // Main Deep Work Block
    if (hasGameDev) {
      pushBlock(120, 'Deep Focus: Game Development', [
        'Open project and pick one small mechanic or bug',
        'Run two 45-minute focused build sprints',
        'Playtest changes and jot next step before stopping',
      ]);
    } else if (hasCoding) {
      pushBlock(120, 'Deep Focus: Coding & Building', [
        'Define one clear feature or fix to ship today',
        'Code uninterrupted with notifications muted',
        'Commit clean progress and note tomorrow’s starting point',
      ]);
    } else if (hasBusiness) {
      pushBlock(120, 'Deep Focus: Core Business & Work', [
        'Tackle highest-leverage client or product task first',
        'Complete one concrete deliverable before checking messages',
        'Log progress and clear quick follow-ups',
      ]);
    } else {
      pushBlock(120, 'Main Priority Deep Work', [
        'Work on your #1 priority task one step at a time',
        'Take a 5-minute eyes-off-screen breather halfway',
        'Wrap up by noting the next tiny step',
      ]);
    }

    // Midday recharge
    pushBlock(60, 'Lunch & Screen-Free Recharge', [
      'Step away from desk for a nourishing meal',
      'Short walk or quiet rest to reset attention',
    ]);

    // Afternoon skill / creative / secondary block
    if (hasCreative) {
      pushBlock(90, 'Creative Practice & Craft', [
        '10-minute low-pressure warm-up sketch or scene setup',
        'Focused hands-on creation sprint',
        'Save work and capture one improvement idea',
      ]);
    } else {
      pushBlock(90, 'Skill Building & Practical Tasks', [
        'Advance secondary project or study notes (45m)',
        'Clear small admin errands and messages in one batch',
        'Tidy workspace',
      ]);
    }

    // Late afternoon personal time + evening wind-down
    pushBlock(60, 'Personal Time & Recovery', [
      'Unplug from work obligations',
      'Spend time on hobbies, family, or outdoor walk',
    ]);

    const windDownStart = Math.max(cursor + 120, 20 * 60 + 30);
    blocks.push({
      timeRange: formatWindow(windDownStart, windDownStart + 60),
      title: 'Evening Wind-Down & Tomorrow Prep',
      steps: [
        'Check off completed routine blocks and tasks',
        'Choose 1 main priority for tomorrow',
        'Dim screens and read or relax before sleep',
      ],
    });

    plan.routineBlocks = blocks;
  }

  if (wantsDream) {
    plan.dreams = [
      {
        title: coreThemeTitle,
        whyItMatters:
          'Living with daily intention, creative ownership, and long-term freedom.',
        description: `Built from your prompt: "${userPrompt.slice(0, 140)}"`,
      },
    ];
  }

  if (wantsGoal || (wantsDream && options?.includeDreamGoalTasks)) {
    plan.goals = [
      {
        title: `90-Day Milestone: ${coreThemeTitle}`,
        why: 'Consistent daily execution turns long-term vision into visible proof.',
        horizon: '90-day',
        priority: 'high',
      },
    ];
  }

  if (wantsTasks) {
    const generatedTasks: ProposedTask[] = [];
    if (hasEnglish) {
      generatedTasks.push({
        title: 'Complete 25-minute English speaking & sentence drill',
        priority: 'high',
        estimatedDuration: 25,
        dueToday: true,
        subtasks: [
          'Open study passage (2m)',
          'Read aloud and highlight 3 useful phrases',
          'Write 3 original sentences using them',
        ],
      });
    }
    if (hasGameDev || hasCoding) {
      generatedTasks.push({
        title: hasGameDev
          ? 'Build and test one core game mechanic prototype'
          : 'Ship one focused coding milestone today',
        priority: 'high',
        estimatedDuration: 45,
        dueToday: true,
        subtasks: [
          'Open project and define 1 concrete outcome (2m)',
          'Implement core logic in a 25m sprint',
          'Test and note next tiny improvement',
        ],
      });
    }
    if (hasFitness) {
      generatedTasks.push({
        title: 'Complete today’s strength & mobility workout',
        priority: 'medium',
        estimatedDuration: 30,
        dueToday: true,
        subtasks: ['Put on workout clothes & warm up (3m)', 'Main sets', 'Cool-down stretch'],
      });
    }
    if (generatedTasks.length === 0) {
      generatedTasks.push(
        {
          title: `First 25-minute focus sprint: ${coreThemeTitle}`,
          priority: 'high',
          estimatedDuration: 25,
          dueToday: true,
          subtasks: [
            'Clear desk and open needed materials (2m)',
            'Complete first small deliverable',
            'Mark progress in Today',
          ],
        },
        {
          title: 'Review today’s routine and lock in #1 priority',
          priority: 'medium',
          estimatedDuration: 15,
          dueToday: true,
          subtasks: ['Check schedule blocks', 'Start 10m gentle focus'],
        }
      );
    }
    plan.tasks = generatedTasks;
  }

  const createdParts: string[] = [];
  if (plan.routineBlocks && plan.routineBlocks.length > 0) {
    createdParts.push(`a **${plan.routineBlocks.length}-block Daily Routine**`);
  }
  if (plan.dreams && plan.dreams.length > 0) {
    createdParts.push(`your **Dream** ("${plan.dreams[0].title}")`);
  }
  if (plan.goals && plan.goals.length > 0) {
    createdParts.push(`a **90-Day Goal**`);
  }
  if (plan.tasks && plan.tasks.length > 0) {
    createdParts.push(`**${plan.tasks.length} starter ${plan.tasks.length === 1 ? 'task' : 'tasks'}**`);
  }

  const reply = `I set up ${createdParts.join(', ')} directly in your workspace based on what you described. Every block and task includes small, ADHD-friendly steps so it is easy to start right away—and you can edit or undo anything below.`;

  return { reply, plan };
}

/**
 * Generates a structured WorkspaceCreationPlan from natural language using Cloud AI
 * when available, seamlessly falling back to the local adaptive planner.
 */
export async function generateWorkspacePlanFromPrompt(
  userPrompt: string,
  aiSettings?: AISettings,
  options?: { forceRoutine?: boolean; includeDreamGoalTasks?: boolean }
): Promise<{ reply: string; plan: WorkspaceCreationPlan; usedAI: boolean }> {
  const fallback = buildFallbackCreationPlan(userPrompt, options);
  if (aiSettings?.enabled === false) {
    return { ...fallback, usedAI: false };
  }

  try {
    const systemPrompt = `You are the Sariling Mundo AI Architect. The user is describing the daily routine, tasks, goals, or dreams they want in their life system.
Design a realistic, calm, ADHD-friendly setup tailored to their exact request.

Rules:
1. For routineBlocks: use clear 12-hour time ranges like "7:00 – 8:00 AM", "9:00 – 10:30 AM", "1:00 – 2:30 PM", "8:30 – 9:30 PM" in chronological order, with 2 to 4 short concrete steps per block.
2. Only include routineBlocks, dreams, goals, or tasks that match what the user asked for${
      options?.forceRoutine ? ' (MUST include a complete routineBlocks array)' : ''
    }${
      options?.includeDreamGoalTasks
        ? ' (also include 1 cohesive dream, 1 90-day goal, and 2-4 starter tasks with subtasks)'
        : ''
    }.
3. Respond ONLY with valid JSON matching this schema (no markdown code fences):
{
  "reply": "2 concise, warm sentences summarizing what you built for them.",
  "routineMode": "replace",
  "routineBlocks": [
    { "timeRange": "7:00 – 8:00 AM", "title": "Block Title", "steps": ["Step 1", "Step 2", "Step 3"] }
  ],
  "dreams": [
    { "title": "Dream Title", "whyItMatters": "Core motivation", "description": "Optional summary" }
  ],
  "goals": [
    { "title": "Goal Title", "why": "Why it matters", "horizon": "90-day", "priority": "high" }
  ],
  "tasks": [
    { "title": "Concrete task", "priority": "high", "estimatedDuration": 25, "dueToday": true, "subtasks": ["2m starter step", "Step 2"] }
  ]
}`;

    const { text } = await executeOptionalAICall(userPrompt, systemPrompt, aiSettings, {
      plainLanguage: true,
    });
    const cleaned = text.replace(/```json/gi, '').replace(/```/g, '').trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]) as WorkspaceCreationPlan & { reply?: string };
      const sanitized = sanitizeCreationPlan(parsed);
      if (hasPlanItems(sanitized)) {
        return {
          reply:
            typeof parsed.reply === 'string' && parsed.reply.trim()
              ? parsed.reply.trim()
              : fallback.reply,
          plan: sanitized,
          usedAI: true,
        };
      }
    }
  } catch (err) {
    console.warn('AI Workspace Builder fell back to local planner:', err);
  }

  return { ...fallback, usedAI: false };
}

export const AI_CHAT_CREATION_INSTRUCTIONS = `
WORKSPACE CREATION CAPABILITY (CRITICAL):
You CAN directly create Daily Routine schedules, Dreams, Goals, and Tasks inside the user's Sariling Mundo workspace!
Whenever the user asks you to create, build, make, set up, or add a routine/schedule, task(s), goal(s), or dream(s):
1. First write a concise, supportive explanation of what you created.
2. At the very end of your response, output a single <WORKSPACE_ACTIONS>...</WORKSPACE_ACTIONS> tag containing ONLY valid JSON (no markdown fences inside):
<WORKSPACE_ACTIONS>
{
  "routineMode": "replace",
  "routineBlocks": [
    { "timeRange": "7:00 – 8:00 AM", "title": "Morning Reset", "steps": ["Drink water", "Stretch 5m", "Review #1 priority"] }
  ],
  "dreams": [
    { "title": "Dream Title", "whyItMatters": "Core motivation", "description": "Short summary" }
  ],
  "goals": [
    { "title": "90-Day Goal Title", "why": "Why this goal matters", "horizon": "90-day", "priority": "high" }
  ],
  "tasks": [
    { "title": "Actionable task title", "priority": "high", "estimatedDuration": 25, "dueToday": true, "subtasks": ["Tiny 2m first step", "Next step"] }
  ]
}
</WORKSPACE_ACTIONS>
Rules for <WORKSPACE_ACTIONS>:
- Only include arrays (routineBlocks, dreams, goals, tasks) relevant to what the user asked to create.
- Use "routineMode": "replace" when building a full daily routine, or "append" when adding 1-2 extra blocks to their existing routine.
- Format routine timeRange clearly in 12-hour AM/PM format like "7:00 – 8:00 AM" or "1:30 – 3:00 PM".
- Do NOT include <WORKSPACE_ACTIONS> if the user is only asking a question or chatting without wanting items created.`;
