// Migration: seed missing free providers and models from Free-LLM & awesome-freellm-apis
// Created: 2026-12-09
//
// DOWN: reversible (snapshots seeded rows + ids in settings before deleting)

import type { Db } from '../types.js';

const ROLLBACK_SETTING_KEY = 'migration_20261209_extra_free_rollback';

interface ChatSeed {
  platform: string;
  model_id: string;
  display_name: string;
  intelligence_rank: number;
  speed_rank: number;
  size_label: string;
  rpm_limit: number | null;
  rpd_limit: number | null;
  tpm_limit: number | null;
  tpd_limit: number | null;
  monthly_token_budget: string;
  context_window: number | null;
  supports_vision?: number;
  supports_tools?: number;
}

interface EmbeddingSeed {
  family: string;
  platform: string;
  model_id: string;
  display_name: string;
  dimensions: number;
  max_input_tokens: number | null;
  priority: number;
  quota_label: string;
}

interface MediaSeed {
  platform: string;
  model_id: string;
  display_name: string;
  modality: 'image' | 'audio' | 'transcription';
  priority: number;
  quota_label: string;
  meta_json?: string | null;
}

function c(
  platform: string,
  model_id: string,
  display_name: string,
  opts: Partial<Omit<ChatSeed, 'platform' | 'model_id' | 'display_name'>> = {},
): ChatSeed {
  return {
    platform,
    model_id,
    display_name,
    intelligence_rank: opts.intelligence_rank ?? 5,
    speed_rank: opts.speed_rank ?? 5,
    size_label: opts.size_label ?? 'Large',
    rpm_limit: opts.rpm_limit ?? null,
    rpd_limit: opts.rpd_limit ?? null,
    tpm_limit: opts.tpm_limit ?? null,
    tpd_limit: opts.tpd_limit ?? null,
    monthly_token_budget: opts.monthly_token_budget ?? '~1M',
    context_window: opts.context_window ?? 131072,
    supports_vision: opts.supports_vision ?? 0,
    supports_tools: opts.supports_tools ?? 1,
  };
}

const CHAT_SEEDS: readonly ChatSeed[] = [
  // ── Newly integrated providers ─────────────────────────────────────────────
  // SambaNova
  c('sambanova', 'Meta-Llama-3.3-70B-Instruct', 'Llama 3.3 70B', { intelligence_rank: 5, speed_rank: 2, size_label: 'Medium', rpm_limit: 20, rpd_limit: 20, tpd_limit: 200000, context_window: 131072 }),
  c('sambanova', 'DeepSeek-V3.1', 'DeepSeek V3.1', { intelligence_rank: 2, speed_rank: 3, size_label: 'Frontier', rpm_limit: 20, rpd_limit: 20, tpd_limit: 200000, context_window: 131072 }),
  c('sambanova', 'DeepSeek-V3.2', 'DeepSeek V3.2', { intelligence_rank: 2, speed_rank: 3, size_label: 'Frontier', rpm_limit: 20, rpd_limit: 20, tpd_limit: 200000, context_window: 131072 }),
  c('sambanova', 'MiniMax-M2.7', 'MiniMax M2.7', { intelligence_rank: 3, speed_rank: 3, size_label: 'Frontier', rpm_limit: 20, rpd_limit: 20, tpd_limit: 200000, context_window: 131072 }),
  c('sambanova', 'Qwen3-32B', 'Qwen3 32B', { intelligence_rank: 5, speed_rank: 2, size_label: 'Medium', rpm_limit: 20, rpd_limit: 20, tpd_limit: 200000, context_window: 131072 }),

  // xAI (Grok)
  c('xai', 'grok-4.3', 'Grok 4.3', { intelligence_rank: 1, speed_rank: 4, size_label: 'Frontier', context_window: 1048576 }),
  c('xai', 'grok-4.1-fast', 'Grok 4.1 Fast', { intelligence_rank: 3, speed_rank: 2, context_window: 2097152 }),
  c('xai', 'grok-3-mini', 'Grok 3 Mini', { intelligence_rank: 6, speed_rank: 2, size_label: 'Medium', context_window: 131072 }),
  c('xai', 'grok-2', 'Grok 2', { intelligence_rank: 4, speed_rank: 5, context_window: 131072 }),
  c('xai', 'grok-2-mini', 'Grok 2 Mini', { intelligence_rank: 7, speed_rank: 3, size_label: 'Medium', context_window: 131072 }),

  // DeepSeek
  c('deepseek', 'deepseek-chat', 'DeepSeek Chat', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 131072 }),
  c('deepseek', 'deepseek-reasoner', 'DeepSeek Reasoner (R1)', { intelligence_rank: 2, speed_rank: 7, size_label: 'Frontier', context_window: 131072 }),

  // Chutes.ai
  c('chutes', 'deepseek-ai/DeepSeek-R1', 'DeepSeek R1 (Chutes)', { intelligence_rank: 2, speed_rank: 6, size_label: 'Frontier', context_window: 131072 }),
  c('chutes', 'meta-llama/Meta-Llama-3.1-70B-Instruct', 'Llama 3.1 70B (Chutes)', { intelligence_rank: 6, speed_rank: 5, context_window: 131072 }),

  // glhf.chat
  c('glhf', 'hf:meta-llama/Meta-Llama-3.1-70B-Instruct', 'Llama 3.1 70B (glhf)', { intelligence_rank: 6, speed_rank: 5, context_window: 131072 }),
  c('glhf', 'hf:mistralai/Mixtral-8x7B-Instruct-v0.1', 'Mixtral 8x7B (glhf)', { intelligence_rank: 7, speed_rank: 4, size_label: 'Medium', context_window: 32768 }),

  // AI21 Labs
  c('ai21', 'jamba-large-1.7', 'Jamba Large 1.7', { intelligence_rank: 4, speed_rank: 5, rpm_limit: 200, context_window: 262144 }),
  c('ai21', 'jamba-mini-2', 'Jamba Mini 2', { intelligence_rank: 7, speed_rank: 3, size_label: 'Medium', rpm_limit: 200, context_window: 262144 }),

  // Nscale
  c('nscale', 'meta-llama/Llama-3.3-70B-Instruct', 'Llama 3.3 70B (Nscale)', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', context_window: 131072 }),
  c('nscale', 'deepseek-ai/DeepSeek-R1-Distill-Llama-70B', 'DeepSeek R1 Distill 70B (Nscale)', { intelligence_rank: 5, speed_rank: 5, context_window: 131072 }),

  // Nebius AI Studio
  c('nebius', 'Qwen/Qwen3-235B-A22B', 'Qwen3 235B (Nebius)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 131072 }),

  // Alibaba Model Studio (Qwen)
  c('alibaba', 'qwen3.8-flash', 'Qwen3.8 Flash', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 60, context_window: 1048576 }),
  c('alibaba', 'qwen3.7-plus', 'Qwen3.7 Plus', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 60, context_window: 1048576 }),
  c('alibaba', 'qwen3.8-max', 'Qwen3.8 Max', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 60, context_window: 131072 }),
  c('alibaba', 'qwen3.7-max', 'Qwen3.7 Max', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 60, context_window: 131072 }),

  // AetherComputee
  c('aethercomputee', 'deepseek-v4.1-flash', 'DeepSeek V4.1 Flash (Aether)', { intelligence_rank: 3, speed_rank: 4, rpm_limit: 30, tpd_limit: 5000000, context_window: 200000 }),
  c('aethercomputee', 'glm-5.3-flash', 'GLM 5.3 Flash (Aether)', { intelligence_rank: 4, speed_rank: 4, rpm_limit: 30, tpd_limit: 5000000, context_window: 200000 }),
  c('aethercomputee', 'mimo-2.6-flash', 'MiMo 2.6 Flash (Aether)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 30, tpd_limit: 5000000, context_window: 200000 }),
  c('aethercomputee', 'gpt-6-luna', 'GPT-6 Luna (Aether)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 30, tpd_limit: 5000000, context_window: 200000 }),
  c('aethercomputee', 'claude-fable-5.2', 'Claude Fable 5.2 (Aether)', { intelligence_rank: 3, speed_rank: 5, size_label: 'Frontier', rpm_limit: 30, rpd_limit: 20, context_window: 200000 }),

  // AIHubMix
  c('aihubmix', 'coding-glm-5.3-free', 'Coding GLM 5.3 (free)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 5, rpd_limit: 100, tpd_limit: 1000000, context_window: 1048576 }),
  c('aihubmix', 'coding-glm-5.3-flash-free', 'Coding GLM 5.3 Flash (free)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 5, rpd_limit: 100, tpd_limit: 1000000, context_window: 1048576 }),
  c('aihubmix', 'coding-kimi-k3-free', 'Coding Kimi K3 (free)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 5, rpd_limit: 100, tpd_limit: 1000000, context_window: 1048576 }),
  c('aihubmix', 'coding-minimax-m3-free', 'Coding MiniMax M3 (free)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 5, rpd_limit: 500, tpd_limit: 1000000, context_window: 1048576 }),
  c('aihubmix', 'xiaomi-mimo-v2.6-pro-free', 'Xiaomi MiMo V2.6 Pro (free)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 5, rpd_limit: 100, tpd_limit: 1000000, context_window: 1048576 }),
  c('aihubmix', 'nemotron-3-ultra-550b-a55b-free', 'Nemotron 3 Ultra 550B (free)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 5, rpd_limit: 100, tpd_limit: 1000000, context_window: 1048576 }),
  c('aihubmix', 'gemma-4-31b-it-free', 'Gemma 4 31B IT (free)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Large', rpm_limit: 5, rpd_limit: 100, context_window: 262144, supports_vision: 1 }),
  c('aihubmix', 'glm-4.7-flash-free', 'GLM 4.7 Flash (free)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 5, rpd_limit: 500, context_window: 200000 }),

  // AMD Token Lab
  c('amdtoklab', 'Gemma-4-31B-IT', 'Gemma 4 31B IT (Token Lab)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Large', rpm_limit: 20, context_window: 262144, supports_vision: 1 }),
  c('amdtoklab', 'DeepSeek-V4.1-Flash', 'DeepSeek V4.1 Flash (Token Lab)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 20, context_window: 131072 }),
  c('amdtoklab', 'DeepSeek-V4-Flash', 'DeepSeek V4 Flash (Token Lab)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, context_window: 131072 }),
  c('amdtoklab', 'Qwen3.8-27B', 'Qwen3.8 27B (Token Lab)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpm_limit: 20, context_window: 262144 }),
  c('amdtoklab', 'MiniCPM-V-4.7-35B-A3B', 'MiniCPM-V 4.7 35B (Token Lab)', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', rpm_limit: 20, context_window: 131072, supports_vision: 1 }),
  c('amdtoklab', 'MiniCPM5-2B', 'MiniCPM5 2B (Token Lab)', { intelligence_rank: 8, speed_rank: 2, size_label: 'Small', rpm_limit: 20, context_window: 32768 }),

  // AxForge
  c('axforge', 'qwen3.8-27b', 'Qwen3.8 27B (AxForge)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpm_limit: 120, context_window: 262144 }),
  c('axforge', 'qwen3.8-flash-next', 'Qwen3.8 Flash Next (AxForge)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 120, context_window: 262144 }),
  c('axforge', 'glm-5.3-flash', 'GLM 5.3 Flash (AxForge)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 120, context_window: 200000 }),
  c('axforge', 'mimo-2.6-flash', 'MiMo 2.6 Flash (AxForge)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 120, context_window: 200000 }),

  // Baichuan AI
  c('baichuan', 'Baichuan-M3-Plus', 'Baichuan M3 Plus', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 131072 }),
  c('baichuan', 'Baichuan-M3', 'Baichuan M3', { intelligence_rank: 4, speed_rank: 4, context_window: 131072 }),
  c('baichuan', 'Baichuan4-Turbo', 'Baichuan4 Turbo', { intelligence_rank: 5, speed_rank: 3, context_window: 32768 }),
  c('baichuan', 'Baichuan4-Air', 'Baichuan4 Air', { intelligence_rank: 6, speed_rank: 2, size_label: 'Medium', context_window: 32768 }),
  c('baichuan', 'Baichuan4', 'Baichuan4', { intelligence_rank: 5, speed_rank: 4, context_window: 32768 }),
  c('baichuan', 'Baichuan3-Turbo-128k', 'Baichuan3 Turbo 128k', { intelligence_rank: 7, speed_rank: 4, size_label: 'Medium', context_window: 131072 }),

  // Baseten
  c('baseten', 'zai-org/GLM-5.3', 'GLM 5.3 (Baseten)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 15, context_window: 200000 }),
  c('baseten', 'zai-org/GLM-5.3-Flash', 'GLM 5.3 Flash (Baseten)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 15, context_window: 200000 }),
  c('baseten', 'deepseek-ai/DeepSeek-V4.1-Flash', 'DeepSeek V4.1 Flash (Baseten)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 15, context_window: 131072 }),
  c('baseten', 'deepseek-ai/DeepSeek-V4-Pro-0813', 'DeepSeek V4 Pro (Baseten)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 15, context_window: 131072 }),
  c('baseten', 'moonshotai/Kimi-K3', 'Kimi K3 (Baseten)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 15, context_window: 262144 }),
  c('baseten', 'nvidia/NVIDIA-Nemotron-3-Ultra-550B-A55B', 'Nemotron 3 Ultra 550B (Baseten)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 15, context_window: 262144 }),
  c('baseten', 'openai/gpt-oss-120b', 'GPT-OSS 120B (Baseten)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 15, context_window: 131072 }),

  // BF16
  c('bf16', 'deepseek/deepseek-v4.1-flash-uncensored', 'DeepSeek V4.1 Flash Uncensored', { intelligence_rank: 3, speed_rank: 4, rpm_limit: 180, context_window: 131072 }),
  c('bf16', 'deepseek/deepseek-v4.1-flash-uncensored-fast', 'DeepSeek V4.1 Flash Fast', { intelligence_rank: 4, speed_rank: 2, rpm_limit: 180, context_window: 131072 }),
  c('bf16', 'zai-org/glm-5.3-flash-uncensored', 'GLM 5.3 Flash Uncensored', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 180, context_window: 200000 }),
  c('bf16', 'zai-org/glm-5.3-uncensored', 'GLM 5.3 Uncensored', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 180, context_window: 200000 }),
  c('bf16', 'moonshotai/kimi-k3.1-pro-uncensored', 'Kimi K3.1 Pro Uncensored', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 180, context_window: 262144 }),
  c('bf16', 'qwen/qwen4-35b-a3b-uncensored', 'Qwen4 35B-A3B Uncensored', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 180, context_window: 131072 }),

  // Dahl Inference
  c('dahl', 'zai-org/GLM-5.3-Flash', 'GLM 5.3 Flash (Dahl)', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),
  c('dahl', 'MiniMaxAI/MiniMax-M2.7', 'MiniMax M2.7 (Dahl)', { intelligence_rank: 3, speed_rank: 4, context_window: 200000 }),
  c('dahl', 'deepseek-ai/DeepSeek-V4-Flash-0731', 'DeepSeek V4 Flash (Dahl)', { intelligence_rank: 4, speed_rank: 3, context_window: 131072 }),

  // Fireworks AI
  c('fireworks', 'accounts/fireworks/models/nemotron-lightning-3p5-30b-a3b', 'Nemotron 3.5 Lightning (Fireworks)', { intelligence_rank: 4, speed_rank: 2, size_label: 'Medium', rpm_limit: 10, context_window: 262144 }),
  c('fireworks', 'accounts/fireworks/models/minimax-m3', 'MiniMax M3 (Fireworks)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 10, context_window: 262144 }),
  c('fireworks', 'accounts/fireworks/models/gpt-oss-120b', 'GPT-OSS 120B (Fireworks)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 10, context_window: 131072 }),
  c('fireworks', 'accounts/fireworks/models/glm-5p3-flash', 'GLM 5.3 Flash (Fireworks)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 10, context_window: 200000 }),
  c('fireworks', 'accounts/fireworks/models/glm-5p3', 'GLM 5.3 (Fireworks)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 10, context_window: 200000 }),
  c('fireworks', 'accounts/fireworks/models/deepseek-v4p1-flash', 'DeepSeek V4.1 Flash (Fireworks)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 10, context_window: 131072 }),
  c('fireworks', 'accounts/fireworks/models/kimi-k3', 'Kimi K3 (Fireworks)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 10, context_window: 262144 }),

  // Friendli AI
  c('friendli', 'zai-org/GLM-5.1', 'GLM 5.1 (Friendli)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 200000 }),
  c('friendli', 'google/gemma-4-31B-it', 'Gemma 4 31B IT (Friendli)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Large', context_window: 262144, supports_vision: 1 }),
  c('friendli', 'zai-org/GLM-5.3-Flash', 'GLM 5.3 Flash (Friendli)', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),

  // Hanzo AI
  c('hanzo', 'hanzo/zen', 'Hanzo Zen', { intelligence_rank: 4, speed_rank: 4, rpd_limit: 50, context_window: 131072 }),
  c('hanzo', 'zen-coder', 'Hanzo Zen Coder', { intelligence_rank: 4, speed_rank: 4, rpd_limit: 50, context_window: 131072 }),
  c('hanzo', 'zen-vl', 'Hanzo Zen VL', { intelligence_rank: 4, speed_rank: 4, rpd_limit: 50, context_window: 131072, supports_vision: 1 }),
  c('hanzo', 'nvidia/nemotron-3-ultra-550b-a55b', 'Nemotron 3 Ultra 550B (Hanzo)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpd_limit: 50, context_window: 262144 }),
  c('hanzo', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'Nemotron 3.5 Lightning (Hanzo)', { intelligence_rank: 4, speed_rank: 2, size_label: 'Medium', rpd_limit: 50, context_window: 262144 }),

  // HPC-AI
  c('hpcai', 'moonshotai/kimi-k2.7-code', 'Kimi K2.7 Code (HPC-AI)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 262144 }),

  // Hyperbolic
  c('hyperbolic', 'deepseek-v4-flash-0731', 'DeepSeek V4 Flash (Hyperbolic)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 300, context_window: 131072 }),
  c('hyperbolic', 'qwen3.8-27b', 'Qwen3.8 27B (Hyperbolic)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 300, context_window: 262144 }),
  c('hyperbolic', 'mimo-v2.6-flash', 'MiMo V2.6 Flash (Hyperbolic)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 300, context_window: 200000 }),
  c('hyperbolic', 'glm-5.3-flash', 'GLM 5.3 Flash (Hyperbolic)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 300, context_window: 200000 }),
  c('hyperbolic', 'deepseek-v4.1-flash', 'DeepSeek V4.1 Flash (Hyperbolic)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 300, context_window: 131072 }),

  // Inception Labs
  c('inception', 'mercury-3', 'Mercury 3 (Diffusion LLM)', { intelligence_rank: 3, speed_rank: 1, size_label: 'Frontier', rpm_limit: 1000, tpm_limit: 1000000, context_window: 131072 }),
  c('inception', 'mercury-2.5', 'Mercury 2.5', { intelligence_rank: 4, speed_rank: 1, rpm_limit: 1000, tpm_limit: 1000000, context_window: 131072 }),
  c('inception', 'mercury-2', 'Mercury 2', { intelligence_rank: 5, speed_rank: 1, size_label: 'Medium', rpm_limit: 1000, tpm_limit: 1000000, context_window: 131072 }),

  // Inpherio
  c('inpherio', 'qwen3.5:2b', 'Qwen3.5 2B (Inpherio)', { intelligence_rank: 8, speed_rank: 2, size_label: 'Small', rpd_limit: 100, context_window: 32768 }),
  c('inpherio', 'qwen3.5:0.8b', 'Qwen3.5 0.8B (Inpherio)', { intelligence_rank: 9, speed_rank: 1, size_label: 'Small', rpd_limit: 100, context_window: 32768 }),
  c('inpherio', 'granite3.3:2b', 'Granite 3.3 2B (Inpherio)', { intelligence_rank: 8, speed_rank: 2, size_label: 'Small', rpd_limit: 100, context_window: 131072 }),

  // Kado
  c('kado', 'kado', 'Kado Router', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 60, rpd_limit: 1000, context_window: 131072 }),
  c('kado', 'kado-overflow', 'Kado Overflow', { intelligence_rank: 5, speed_rank: 4, rpm_limit: 60, rpd_limit: 1000, context_window: 131072 }),

  // Mixlayer
  c('mixlayer', 'qwen/qwen3.5-4b-free', 'Qwen3.5 4B (Mixlayer Free)', { intelligence_rank: 7, speed_rank: 2, size_label: 'Small', context_window: 131072 }),

  // Moark (Gitee AI)
  c('moark', 'deepseek-v4-flash-0731', 'DeepSeek V4 Flash (Moark)', { intelligence_rank: 4, speed_rank: 4, rpd_limit: 100, context_window: 131072 }),
  c('moark', 'GLM-5.3-Flash', 'GLM 5.3 Flash (Moark)', { intelligence_rank: 4, speed_rank: 4, rpd_limit: 100, context_window: 200000 }),
  c('moark', 'qwen3.8-27b', 'Qwen3.8 27B (Moark)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpd_limit: 100, context_window: 262144 }),

  // NLP Cloud
  c('nlpcloud', 'gpt-oss-120b', 'GPT-OSS 120B (NLP Cloud)', { intelligence_rank: 3, speed_rank: 5, context_window: 131072 }),
  c('nlpcloud', 'finetuned-llama-3-70b', 'Fine-tuned Llama 3 70B', { intelligence_rank: 6, speed_rank: 5, context_window: 32768 }),
  c('nlpcloud', 'chatdolphin', 'ChatDolphin', { intelligence_rank: 7, speed_rank: 5, size_label: 'Medium', context_window: 32768 }),

  // Nous Portal
  c('nous', 'stepfun/step-3.7-flash:free', 'Step 3.7 Flash (Nous Free)', { intelligence_rank: 4, speed_rank: 3, context_window: 262144 }),
  c('nous', 'upstage/solar-mini4:free', 'Solar Mini 4 (Nous Free)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', context_window: 131072 }),
  c('nous', 'qwen/qwen4-max:free', 'Qwen4 Max (Nous Free)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 262144 }),
  c('nous', 'tencent/hy4-flash:free', 'Hunyuan 4 Flash (Nous Free)', { intelligence_rank: 4, speed_rank: 3, context_window: 262144 }),

  // Novita AI
  c('novita', 'zai-org/glm-5.3', 'GLM 5.3 (Novita)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 60, context_window: 200000 }),
  c('novita', 'qwen/qwen3.8-27b', 'Qwen3.8 27B (Novita)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 60, context_window: 262144 }),
  c('novita', 'meta-llama/llama-3.3-70b-instruct', 'Llama 3.3 70B (Novita)', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', rpm_limit: 60, context_window: 131072 }),

  // Regolo.ai
  c('regolo', 'gpt-oss-120b', 'GPT-OSS 120B (Regolo)', { intelligence_rank: 3, speed_rank: 4, tpd_limit: 1000000, context_window: 131072 }),
  c('regolo', 'qwen3.8-27b', 'Qwen3.8 27B (Regolo)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', tpd_limit: 1000000, context_window: 262144 }),
  c('regolo', 'gemma4-31b', 'Gemma 4 31B (Regolo)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Large', tpd_limit: 1000000, context_window: 262144, supports_vision: 1 }),
  c('regolo', 'glm5.2', 'GLM 5.2 (Regolo)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', tpd_limit: 1000000, context_window: 200000 }),
  c('regolo', 'mistral-small-4-119b', 'Mistral Small 4 119B (Regolo)', { intelligence_rank: 3, speed_rank: 4, tpd_limit: 1000000, context_window: 131072 }),
  c('regolo', 'apertus-70b', 'Apertus 70B (Regolo)', { intelligence_rank: 5, speed_rank: 4, tpd_limit: 1000000, context_window: 131072 }),

  // Runcrate
  c('runcrate', 'deepseek-ai/DeepSeek-V4.1-Flash', 'DeepSeek V4.1 Flash (Runcrate)', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
  c('runcrate', 'zai-org/GLM-5.3-Flash', 'GLM 5.3 Flash (Runcrate)', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),
  c('runcrate', 'zai-org/GLM-5.3', 'GLM 5.3 (Runcrate)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 200000 }),
  c('runcrate', 'openai/gpt-oss-120b', 'GPT-OSS 120B (Runcrate)', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
  c('runcrate', 'Qwen/Qwen3.8-Flash', 'Qwen3.8 Flash (Runcrate)', { intelligence_rank: 4, speed_rank: 3, context_window: 262144 }),

  // Sarvam AI
  c('sarvam', 'sarvam-105b', 'Sarvam 105B', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 131072 }),
  c('sarvam', 'sarvam-105b-conversations', 'Sarvam 105B Conversations', { intelligence_rank: 4, speed_rank: 4, size_label: 'Frontier', context_window: 131072 }),

  // Scaleway Generative APIs
  c('scaleway', 'gpt-oss-120b', 'GPT-OSS 120B (Scaleway)', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
  c('scaleway', 'qwen3.8-27b', 'Qwen3.8 27B (Scaleway)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', context_window: 262144 }),
  c('scaleway', 'qwen3.5-397b-a17b', 'Qwen3.5 397B-A17B (Scaleway)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 262144 }),
  c('scaleway', 'glm-5.3', 'GLM 5.3 (Scaleway)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 200000 }),
  c('scaleway', 'deepseek-v4.1-flash-1017', 'DeepSeek V4.1 Flash (Scaleway)', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
  c('scaleway', 'gemma-4-26b-a4b-it', 'Gemma 4 26B-A4B (Scaleway)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Large', context_window: 262144, supports_vision: 1 }),
  c('scaleway', 'qwen3-235b-a22b-instruct-2507', 'Qwen3 235B (Scaleway)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 131072 }),
  c('scaleway', 'devstral-2-123b-instruct-2512', 'Devstral 2 123B (Scaleway)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Medium', context_window: 262144 }),
  c('scaleway', 'qwen3-coder-30b-a3b-instruct', 'Qwen3 Coder 30B (Scaleway)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 262144 }),
  c('scaleway', 'mistral-medium-3.5-128b', 'Mistral Medium 3.5 (Scaleway)', { intelligence_rank: 4, speed_rank: 4, context_window: 131072 }),
  c('scaleway', 'llama-3.3-70b-instruct', 'Llama 3.3 70B (Scaleway)', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', context_window: 131072 }),
  c('scaleway', 'pixtral-12b-2409', 'Pixtral 12B (Scaleway)', { intelligence_rank: 7, speed_rank: 3, size_label: 'Medium', context_window: 131072, supports_vision: 1 }),

  // SenseNova
  c('sensenova', 'sensenova-6.8-flash-lite', 'SenseNova 6.8 Flash Lite', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 131072 }),

  // Token Harbor
  c('tokenharbor', 'deepseek-v4.1-flash:free', 'DeepSeek V4.1 Flash (Token Harbor)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 60, context_window: 131072 }),
  c('tokenharbor', 'mimo-v2.6-flash:free', 'MiMo V2.6 Flash (Token Harbor)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 60, context_window: 200000 }),
  c('tokenharbor', 'th-rudder', 'TH Rudder (Auto Free)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 60, context_window: 131072 }),

  // UncensoredLabs
  c('uncensoredlabs', 'deepseek-v4.1-flash-fast', 'DeepSeek V4.1 Flash Fast (Uncensored)', { intelligence_rank: 3, speed_rank: 2, context_window: 131072 }),
  c('uncensoredlabs', 'deepseek-v4.1-flash-1017-abliterated', 'DeepSeek V4.1 Flash Abliterated', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
  c('uncensoredlabs', 'minimax-m3.1-flash', 'MiniMax M3.1 Flash (Uncensored)', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),
  c('uncensoredlabs', 'kimi-k3.1-pro', 'Kimi K3.1 Pro (Uncensored)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 262144 }),
  c('uncensoredlabs', 'glm-5.3-abliterated', 'GLM 5.3 Abliterated', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 200000 }),
  c('uncensoredlabs', 'glm-5.3-flash-abliterated', 'GLM 5.3 Flash Abliterated', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),

  // Vercel AI Gateway
  c('vercel', 'nvidia/nemotron-3.5-lightning-free', 'Nemotron 3.5 Lightning (Vercel Free)', { intelligence_rank: 4, speed_rank: 2, size_label: 'Medium', context_window: 262144 }),
  c('vercel', 'meta/llama-3.3-70b', 'Llama 3.3 70B (Vercel)', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', context_window: 131072 }),
  c('vercel', 'minimax/minimax-m3.1-flash', 'MiniMax M3.1 Flash (Vercel)', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),
  c('vercel', 'zai/glm-4.7-flash', 'GLM 4.7 Flash (Vercel)', { intelligence_rank: 5, speed_rank: 3, context_window: 200000 }),
  c('vercel', 'google/gemini-2.5-flash', 'Gemini 2.5 Flash (Vercel)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', context_window: 1048576, supports_vision: 1 }),
  c('vercel', 'openai/gpt-oss-120b', 'GPT-OSS 120B (Vercel)', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
  c('vercel', 'reflection/beam-free', 'Beam Free (Vercel)', { intelligence_rank: 4, speed_rank: 3, context_window: 131072 }),
  c('vercel', 'recursive/flint-v1.0', 'Recursive Flint v1.0 (Vercel)', { intelligence_rank: 4, speed_rank: 3, context_window: 262144 }),

  // VLM Run Gateway
  c('vlmrun', 'qwen/qwen3.8-27b', 'Qwen3.8 27B (VLM Run)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 10, rpd_limit: 100, context_window: 262144 }),
  c('vlmrun', 'google/gemma4-26b-a4b-it', 'Gemma 4 26B-A4B (VLM Run)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Large', rpm_limit: 10, rpd_limit: 100, context_window: 262144, supports_vision: 1 }),
  c('vlmrun', 'qwen/qwen3.5-0.8b', 'Qwen3.5 0.8B (VLM Run)', { intelligence_rank: 9, speed_rank: 1, size_label: 'Small', rpm_limit: 10, rpd_limit: 100, context_window: 32768 }),
  c('vlmrun', 'zai-org/glm-ocr', 'GLM OCR (VLM Run)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Small', rpm_limit: 10, rpd_limit: 100, context_window: 131072, supports_vision: 1 }),

  // Google Vertex AI Express Mode
  c('vertex', 'gemini-3.1-pro-preview', 'Gemini 3.1 Pro Preview (Vertex)', { intelligence_rank: 1, speed_rank: 5, size_label: 'Frontier', rpm_limit: 10, context_window: 1048576, supports_vision: 1 }),
  c('vertex', 'gemini-3-flash-preview', 'Gemini 3 Flash Preview (Vertex)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 10, context_window: 1048576, supports_vision: 1 }),
  c('vertex', 'gemini-2.5-pro', 'Gemini 2.5 Pro (Vertex)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Large', rpm_limit: 10, context_window: 1048576, supports_vision: 1 }),
  c('vertex', 'gemini-2.5-flash', 'Gemini 2.5 Flash (Vertex)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 10, context_window: 1048576, supports_vision: 1 }),
  c('vertex', 'gemini-2.5-flash-lite', 'Gemini 2.5 Flash-Lite (Vertex)', { intelligence_rank: 7, speed_rank: 2, size_label: 'Medium', rpm_limit: 10, context_window: 1048576, supports_vision: 1 }),

  // IBM watsonx.ai (Lite plan)
  c('watsonx', 'ibm/granite-4-h-small', 'Granite 4 H Small (watsonx)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', rpm_limit: 60, context_window: 131072 }),
  c('watsonx', 'meta-llama/llama-3-3-70b-instruct', 'Llama 3.3 70B (watsonx)', { intelligence_rank: 5, speed_rank: 4, rpm_limit: 60, context_window: 131072 }),
  c('watsonx', 'meta-llama/llama-4-maverick-17b-128e-instruct-fp8', 'Llama 4 Maverick 17B (watsonx)', { intelligence_rank: 3, speed_rank: 3, size_label: 'Frontier', rpm_limit: 60, context_window: 1048576, supports_vision: 1 }),
  c('watsonx', 'openai/gpt-oss-120b', 'GPT-OSS 120B (watsonx)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 60, context_window: 131072 }),
  c('watsonx', 'mistralai/mistral-small-3-1-24b-instruct-2503', 'Mistral Small 3.1 24B (watsonx)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', rpm_limit: 60, context_window: 131072 }),

  // ── Missing free chat models on existing ungated providers ─────────────────
  // Agnes AI
  c('agnes', 'agnes-3.0-flash', 'Agnes 3.0 Flash', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 30, context_window: 524288 }),
  c('agnes', 'agnes-2.5-flash', 'Agnes 2.5 Flash', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 30, context_window: 524288 }),

  // AI Horde
  c('aihorde', 'koboldcpp/Qwen3-4B', 'Qwen3 4B (AI Horde)', { intelligence_rank: 8, speed_rank: 7, size_label: 'Small', context_window: 8192, supports_tools: 0 }),
  c('aihorde', 'koboldcpp/Llama-3.2-1B-Instruct', 'Llama 3.2 1B (AI Horde)', { intelligence_rank: 9, speed_rank: 6, size_label: 'Small', context_window: 32768, supports_tools: 0 }),
  c('aihorde', 'koboldcpp/L3-8B-Stheno-v3.2', 'L3 8B Stheno v3.2 (AI Horde)', { intelligence_rank: 8, speed_rank: 7, size_label: 'Small', context_window: 8192, supports_tools: 0 }),
  c('aihorde', 'koboldcpp/Rocinante-XL-16B-v1', 'Rocinante XL 16B (AI Horde)', { intelligence_rank: 7, speed_rank: 7, size_label: 'Medium', context_window: 16384, supports_tools: 0 }),

  // Aion Labs
  c('aion', 'aion-labs/aion-2.0', 'Aion 2.0', { intelligence_rank: 4, speed_rank: 4, rpm_limit: 15, tpd_limit: 20000, context_window: 131072 }),
  c('aion', 'aion-labs/aion-3.0-mini', 'Aion 3.0 Mini', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 15, tpd_limit: 20000, context_window: 131072 }),
  c('aion', 'aion-labs/aion-3.5-mini', 'Aion 3.5 Mini', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 15, tpd_limit: 20000, context_window: 262144 }),

  // AMD Radeon Cloud
  c('radeon', 'GLM-5.3-Flash', 'GLM 5.3 Flash (Radeon)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, context_window: 200000 }),
  c('radeon', 'MiMo-V2.6-Flash', 'MiMo V2.6 Flash (Radeon)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 20, context_window: 200000 }),
  c('radeon', 'Qwen3.8-Flash-Next', 'Qwen3.8 Flash Next (Radeon)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, context_window: 262144 }),
  c('radeon', 'DeepSeek-V4.1-Flash', 'DeepSeek V4.1 Flash (Radeon)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 20, context_window: 131072 }),
  c('radeon', 'MiniCPM-V-4.7-35B-A3B', 'MiniCPM-V 4.7 35B (Radeon)', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', rpm_limit: 20, context_window: 131072, supports_vision: 1 }),
  c('radeon', 'Gemma-4-31B-IT', 'Gemma 4 31B IT (Radeon)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Large', rpm_limit: 20, context_window: 262144, supports_vision: 1 }),
  c('radeon', 'Qwen3.8-27B', 'Qwen3.8 27B (Radeon)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpm_limit: 20, context_window: 262144 }),

  // BazaarLink
  c('bazaarlink', 'auto:free', 'BazaarLink Auto Free', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 10, context_window: 131072 }),

  // Cerebras
  c('cerebras', 'qwen-3.8-27b', 'Qwen 3.8 27B (Cerebras)', { intelligence_rank: 4, speed_rank: 1, size_label: 'Medium', rpm_limit: 5, tpm_limit: 30000, tpd_limit: 1000000, context_window: 131072 }),

  // CheapLLM
  c('cheapllm', 'deepseek-v4.1-flash-1017', 'DeepSeek V4.1 Flash (CheapLLM)', { intelligence_rank: 3, speed_rank: 5, context_window: 131072 }),

  // Cloudflare Workers AI
  c('cloudflare', '@cf/utter-project/eurollm-9b-it', 'EuroLLM 9B IT', { intelligence_rank: 7, speed_rank: 3, size_label: 'Small', context_window: 32768 }),
  c('cloudflare', '@cf/swiss-ai/apertus-v1.5-8b', 'Apertus v1.5 8B', { intelligence_rank: 7, speed_rank: 3, size_label: 'Small', context_window: 65536 }),
  c('cloudflare', '@cf/aisingapore/gemma-sea-lion-v4-27b-it', 'Gemma SEA-LION v4 27B', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', context_window: 131072 }),
  c('cloudflare', '@cf/qwen/qwen2.5-coder-32b-instruct', 'Qwen 2.5 Coder 32B', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', context_window: 32768 }),
  c('cloudflare', '@cf/meta/llama-3.2-11b-vision-instruct', 'Llama 3.2 11B Vision', { intelligence_rank: 7, speed_rank: 3, size_label: 'Small', context_window: 131072, supports_vision: 1 }),
  c('cloudflare', '@cf/qwen/qwen3.8-27b', 'Qwen 3.8 27B (Cloudflare)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', context_window: 131072 }),
  c('cloudflare', '@cf/mistralai/mistral-small-3.1-24b-instruct', 'Mistral Small 3.1 24B', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', context_window: 131072, supports_vision: 1 }),

  // Cohere
  c('cohere', 'command-a-translate-08-2025', 'Command A Translate', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 20, context_window: 131072 }),
  c('cohere', 'command-a-vision-07-2025', 'Command A Vision', { intelligence_rank: 4, speed_rank: 4, rpm_limit: 20, context_window: 131072, supports_vision: 1 }),
  c('cohere', 'north-mini-code-1.0', 'North Mini Code 1.0', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, context_window: 131072 }),
  c('cohere', 'command-r7b-12-2024', 'Command R7B', { intelligence_rank: 8, speed_rank: 2, size_label: 'Small', rpm_limit: 20, context_window: 131072 }),
  c('cohere', 'command-a-plus-05-2026', 'Command A Plus', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 20, context_window: 262144 }),
  c('cohere', 'c4ai-aya-expanse-32b', 'Aya Expanse 32B', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, context_window: 131072 }),

  // Google AI Studio
  c('google', 'gemini-3.8-flash', 'Gemini 3.8 Flash', { intelligence_rank: 2, speed_rank: 3, size_label: 'Frontier', rpm_limit: 15, context_window: 1048576, supports_vision: 1 }),
  c('google', 'gemini-3.6-flash', 'Gemini 3.6 Flash', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 15, context_window: 1048576, supports_vision: 1 }),
  c('google', 'gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', { intelligence_rank: 5, speed_rank: 2, size_label: 'Medium', rpm_limit: 15, context_window: 1048576, supports_vision: 1 }),
  c('google', 'gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite', { intelligence_rank: 6, speed_rank: 2, size_label: 'Medium', rpm_limit: 15, context_window: 1048576, supports_vision: 1 }),
  c('google', 'gemini-4-hydrogen', 'Gemini 4 Hydrogen', { intelligence_rank: 2, speed_rank: 2, size_label: 'Frontier', rpm_limit: 15, context_window: 1048576, supports_vision: 1 }),

  // Kilo Code Gateway
  c('kilo', 'nvidia/nemotron-3.5-lightning:free', 'Nemotron 3.5 Lightning (free)', { intelligence_rank: 4, speed_rank: 2, size_label: 'Medium', context_window: 262144 }),
  c('kilo', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free', 'Nemotron 3 Nano Omni (free)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 262144, supports_vision: 1 }),
  c('kilo', 'reflection/beam-free', 'Reflection Beam (free)', { intelligence_rank: 4, speed_rank: 3, context_window: 131072 }),
  c('kilo', 'nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super VL (free)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 1048576, supports_vision: 1 }),
  c('kilo', 'nvidia/nemotron-3-ultra-550b-a55b:free', 'Nemotron 3 Ultra 550B (free)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', context_window: 1048576 }),
  c('kilo', 'kilo-auto/free', 'Kilo Auto (free)', { intelligence_rank: 3, speed_rank: 3, context_window: 1048576 }),
  c('kilo', 'stealth/glyph-cluster', 'Glyph Cluster (Kilo free)', { intelligence_rank: 3, speed_rank: 3, context_window: 262144 }),
  c('kilo', 'baidu/ernie-5.5-flash-preview:free', 'ERNIE 5.5 Flash Preview (free)', { intelligence_rank: 4, speed_rank: 3, context_window: 131072 }),
  c('kilo', 'liquid/lfm-3-1.7b:free', 'Liquid LFM 3 1.7B (free)', { intelligence_rank: 8, speed_rank: 1, size_label: 'Small', context_window: 131072 }),
  c('kilo', 'particle-ai/particle-1:free', 'Particle-1 (free)', { intelligence_rank: 4, speed_rank: 3, context_window: 1048576 }),
  c('kilo', 'recursive/flint-v1.0:free', 'Recursive Flint v1.0 (free)', { intelligence_rank: 4, speed_rank: 3, context_window: 262144 }),

  // KiosAPI
  c('kiosapi', 'zai/glm-4.7-flash', 'GLM 4.7 Flash (KiosAPI)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 5, rpd_limit: 50, context_window: 200000 }),
  c('kiosapi', 'google/gemma-4-26b', 'Gemma 4 26B (KiosAPI)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpm_limit: 5, rpd_limit: 50, context_window: 262144, supports_vision: 1 }),
  c('kiosapi', 'aisingapore/sea-lion-27b', 'SEA-LION 27B (KiosAPI)', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', rpm_limit: 5, rpd_limit: 50, context_window: 131072 }),

  // LLM7.io
  c('llm7', 'deepseek-r1-0528', 'DeepSeek R1 0528 (LLM7)', { intelligence_rank: 2, speed_rank: 6, size_label: 'Frontier', rpm_limit: 30, context_window: 131072 }),
  c('llm7', 'deepseek-v3-0324', 'DeepSeek V3 0324 (LLM7)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 30, context_window: 131072 }),
  c('llm7', 'gpt-4o-mini', 'GPT-4o Mini (LLM7)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 30, context_window: 131072, supports_vision: 1 }),
  c('llm7', 'gpt-oss-120b', 'GPT-OSS 120B (LLM7)', { intelligence_rank: 3, speed_rank: 4, rpm_limit: 30, context_window: 131072 }),
  c('llm7', 'glm-4.6v-flash', 'GLM 4.6V Flash (LLM7)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 30, context_window: 131072, supports_vision: 1 }),

  // LLM.kiwi
  c('llmkiwi', 'auto', 'LLM.kiwi Auto', { intelligence_rank: 4, speed_rank: 3, context_window: 131072 }),
  c('llmkiwi', 'minimax-m3', 'MiniMax M3 (LLM.kiwi)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 200000 }),
  c('llmkiwi', 'nemotron-3-ultra', 'Nemotron 3 Ultra (LLM.kiwi)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', context_window: 262144 }),
  c('llmkiwi', 'nemotron-3-super', 'Nemotron 3 Super (LLM.kiwi)', { intelligence_rank: 3, speed_rank: 4, context_window: 262144 }),
  c('llmkiwi', 'minimax-m2.5', 'MiniMax M2.5 (LLM.kiwi)', { intelligence_rank: 4, speed_rank: 4, context_window: 131072 }),

  // MegaNova AI
  c('meganova', 'meganova-ai/manta-pro-1.0', 'Manta Pro 1.0', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 20, rpd_limit: 100, context_window: 131072 }),
  c('meganova', 'meganova-ai/manta-flash-1.0', 'Manta Flash 1.0', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 60, rpd_limit: 300, context_window: 131072 }),
  c('meganova', 'meganova-ai/manta-mini-1.0', 'Manta Mini 1.0', { intelligence_rank: 6, speed_rank: 2, size_label: 'Small', rpm_limit: 200, rpd_limit: 500, context_window: 131072 }),
  c('meganova', 'zai-org/GLM-4.7-Flash', 'GLM 4.7 Flash (MegaNova)', { intelligence_rank: 5, speed_rank: 3, rpm_limit: 60, rpd_limit: 300, context_window: 200000 }),

  // NVIDIA NIM
  c('nvidia', 'z-ai/glm-5.3-flash', 'GLM 5.3 Flash (NIM)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 40, context_window: 200000 }),
  c('nvidia', 'nvidia/riva-translate-4b-instruct-v2', 'Riva Translate 4B v2 (NIM)', { intelligence_rank: 7, speed_rank: 2, size_label: 'Small', rpm_limit: 40, context_window: 32768 }),
  c('nvidia', 'nvidia/cosmos-reason2-8b', 'Cosmos Reason2 8B (NIM)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Small', rpm_limit: 40, context_window: 131072, supports_vision: 1 }),
  c('nvidia', 'meta/muse-glimmer-30b', 'Muse Glimmer 30B (NIM)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 40, context_window: 131072 }),
  c('nvidia', 'google/gemma-3-12b-it', 'Gemma 3 12B IT (NIM)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', rpm_limit: 40, context_window: 131072, supports_vision: 1 }),
  c('nvidia', 'nvidia/nemotron-3.5-bolt-e4b', 'Nemotron 3.5 Bolt E4B (NIM)', { intelligence_rank: 6, speed_rank: 2, size_label: 'Small', rpm_limit: 40, context_window: 131072 }),
  c('nvidia', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'Nemotron 3 Nano Omni (NIM)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 40, context_window: 262144, supports_vision: 1 }),
  c('nvidia', 'minimaxai/minimax-m3.1-flash', 'MiniMax M3.1 Flash (NIM)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 40, context_window: 200000 }),
  c('nvidia', 'mistralai/mistral-large-4-1t-a52b', 'Mistral Large 4 (NIM)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 40, context_window: 262144 }),
  c('nvidia', 'stepfun-ai/step-5-preview', 'Step 5 Preview (NIM)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 40, context_window: 262144 }),
  c('nvidia', 'nvidia/nemotron-3.5-super-vl-120b-a12b', 'Nemotron 3.5 Super VL (NIM)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 40, context_window: 262144, supports_vision: 1 }),
  c('nvidia', 'nvidia/nemotron-3-ultra-550b-a55b', 'Nemotron 3 Ultra 550B (NIM)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 40, context_window: 262144 }),
  c('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'Nemotron 3.5 Lightning (NIM)', { intelligence_rank: 4, speed_rank: 2, size_label: 'Medium', rpm_limit: 40, context_window: 262144 }),
  c('nvidia', 'moonshotai/kimi-k3.1-pro', 'Kimi K3.1 Pro (NIM)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 40, context_window: 262144 }),
  c('nvidia', 'poolside/laguna-xs-2.1', 'Laguna XS 2.1 (NIM)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 40, context_window: 262144 }),

  // Ollama Cloud
  c('ollama', 'deepseek-v4-pro:0813', 'DeepSeek V4 Pro (Ollama Cloud)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', context_window: 1048576 }),
  c('ollama', 'minimax-m3', 'MiniMax M3 (Ollama Cloud)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 524288 }),
  c('ollama', 'nemotron-3.5-super:120b', 'Nemotron 3.5 Super 120B (Ollama Cloud)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 262144 }),
  c('ollama', 'qwen3.8:27b', 'Qwen3.8 27B (Ollama Cloud)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', context_window: 262144 }),
  c('ollama', 'qwen3.6:35b', 'Qwen3.6 35B (Ollama Cloud)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', context_window: 262144 }),

  // OpenRouter (:free additions)
  c('openrouter', 'recursive/flint-v1.0:free', 'Recursive Flint v1.0 (free)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, rpd_limit: 50, context_window: 262144 }),
  c('openrouter', 'nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super VL (free)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 20, rpd_limit: 50, context_window: 1048576, supports_vision: 1 }),
  c('openrouter', 'cohere/north-mini-code:free', 'Cohere North Mini Code (free)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, rpd_limit: 50, context_window: 131072 }),
  c('openrouter', 'dots-studio/dots-3-note-preview:free', 'Dots-3 Note Preview (free)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, rpd_limit: 50, context_window: 524288 }),
  c('openrouter', 'nvidia/nemotron-3.5-lightning:free', 'Nemotron 3.5 Lightning (free)', { intelligence_rank: 4, speed_rank: 2, size_label: 'Medium', rpm_limit: 20, rpd_limit: 50, context_window: 1048576 }),
  c('openrouter', 'baidu/ernie-5.5-flash-preview:free', 'ERNIE 5.5 Flash Preview (free)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, rpd_limit: 50, context_window: 131072 }),
  c('openrouter', 'inclusionai/ling-3.2-flash:free', 'Ling 3.2 Flash (free)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, rpd_limit: 50, context_window: 131072 }),
  c('openrouter', 'liquid/lfm-3-1.7b:free', 'Liquid LFM 3 1.7B (free)', { intelligence_rank: 8, speed_rank: 1, size_label: 'Small', rpm_limit: 20, rpd_limit: 50, context_window: 131072 }),
  c('openrouter', 'particle-ai/particle-1:free', 'Particle-1 (free)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 20, rpd_limit: 50, context_window: 1048576 }),
  c('openrouter', 'thinkingmachines/inkling-2-small:free', 'Inkling 2 Small (free)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, rpd_limit: 50, context_window: 131072 }),

  // OpenTyphoon
  c('typhoon', 'typhoon-v2.5-30b-a3b-instruct', 'Typhoon v2.5 30B-A3B', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 200, context_window: 131072 }),
  c('typhoon', 'typhoon-ocr-v1.5', 'Typhoon OCR v1.5', { intelligence_rank: 6, speed_rank: 3, size_label: 'Small', rpm_limit: 20, context_window: 32768, supports_vision: 1 }),

  // OrcaRouter
  c('orcarouter', 'deepseek/deepseek-v4.1-flash-free', 'DeepSeek V4.1 Flash (Orca)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 10, rpd_limit: 50, context_window: 131072 }),
  c('orcarouter', 'deepseek/deepseek-v4-flash-free', 'DeepSeek V4 Flash (Orca)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 10, rpd_limit: 50, context_window: 131072 }),
  c('orcarouter', 'z-ai/glm-5.3-flash-free', 'GLM 5.3 Flash (Orca)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 10, rpd_limit: 50, context_window: 200000 }),
  c('orcarouter', 'tencent/hy4-preview-free', 'Hunyuan 4 Preview (Orca)', { intelligence_rank: 3, speed_rank: 3, rpm_limit: 50, rpd_limit: 250, context_window: 262144 }),
  c('orcarouter', 'tencent/hy3-free', 'Hunyuan 3 (Orca)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 10, rpd_limit: 50, context_window: 131072 }),

  // OVHcloud AI Endpoints
  c('ovh', 'gpt-oss-120b', 'GPT-OSS 120B (OVH)', { intelligence_rank: 3, speed_rank: 4, rpm_limit: 2, context_window: 131072 }),
  c('ovh', 'gpt-oss-20b', 'GPT-OSS 20B (OVH)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 2, context_window: 131072 }),
  c('ovh', 'Meta-Llama-3_3-70B-Instruct', 'Llama 3.3 70B (OVH)', { intelligence_rank: 5, speed_rank: 4, rpm_limit: 2, context_window: 131072 }),
  c('ovh', 'Mistral-Small-3.2-24B-Instruct-2506', 'Mistral Small 3.2 24B (OVH)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', rpm_limit: 2, context_window: 131072 }),
  c('ovh', 'Qwen2.5-VL-72B-Instruct', 'Qwen2.5-VL 72B (OVH)', { intelligence_rank: 5, speed_rank: 4, rpm_limit: 2, context_window: 131072, supports_vision: 1 }),
  c('ovh', 'Qwen3.5-9B', 'Qwen3.5 9B (OVH)', { intelligence_rank: 7, speed_rank: 2, size_label: 'Small', rpm_limit: 2, context_window: 262144 }),
  c('ovh', 'Qwen3.5-397B-A17B', 'Qwen3.5 397B-A17B (OVH)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 2, context_window: 262144 }),
  c('ovh', 'Qwen3.6-27B', 'Qwen3.6 27B (OVH)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpm_limit: 2, context_window: 262144 }),
  c('ovh', 'Qwen3.8-27B', 'Qwen3.8 27B (OVH)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpm_limit: 2, context_window: 262144 }),
  c('ovh', 'DeepSeek-V4.1-Flash-1017', 'DeepSeek V4.1 Flash (OVH)', { intelligence_rank: 3, speed_rank: 4, rpm_limit: 2, context_window: 131072 }),
  c('ovh', 'qwen3.6-35b-a3b', 'Qwen3.6 35B-A3B (OVH)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 2, context_window: 262144 }),
  c('ovh', 'gemma-4-26b-a4b', 'Gemma 4 26B-A4B (OVH)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 2, context_window: 262144, supports_vision: 1 }),
  c('ovh', 'qwen3-vl-30b-a3b', 'Qwen3-VL 30B-A3B (OVH)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 2, context_window: 262144, supports_vision: 1 }),
  c('ovh', 'nemotron3-nano-30b', 'Nemotron 3 Nano 30B (OVH)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 2, context_window: 262144 }),
  c('ovh', 'nemotron3-omni-30b', 'Nemotron 3 Omni 30B (OVH)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 2, context_window: 262144, supports_vision: 1 }),
  c('ovh', 'laguna-xs-2.1', 'Laguna XS 2.1 (OVH)', { intelligence_rank: 4, speed_rank: 3, rpm_limit: 2, context_window: 262144 }),

  // Plugsky
  c('plugsky', 'plugsky-micro', 'Plugsky Micro', { intelligence_rank: 7, speed_rank: 2, size_label: 'Small', rpm_limit: 30, rpd_limit: 100, context_window: 131072 }),
  c('plugsky', 'plugsky-lite', 'Plugsky Lite', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 30, rpd_limit: 100, context_window: 131072 }),

  // Pollinations
  c('pollinations', 'openai/gpt-oss-20b', 'GPT-OSS 20B (Pollinations)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', context_window: 131072 }),
  c('pollinations', 'mistralai/mistral-large-3', 'Mistral Large 3 (Pollinations)', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', context_window: 131072 }),
  c('pollinations', 'moonshotai/kimi-k2.6', 'Kimi K2.6 (Pollinations)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 262144 }),
  c('pollinations', 'z-ai/glm-5.3-flash', 'GLM 5.3 Flash (Pollinations)', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),
  c('pollinations', 'deepseek/deepseek-v4-flash', 'DeepSeek V4 Flash (Pollinations)', { intelligence_rank: 4, speed_rank: 3, context_window: 131072 }),

  // Requesty
  c('requesty', 'google/gemma-4-31b-it', 'Gemma 4 31B IT (Requesty)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Medium', rpm_limit: 20, rpd_limit: 200, context_window: 262144, supports_vision: 1 }),
  c('requesty', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'Nemotron 3 Nano Omni (Requesty)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, rpd_limit: 200, context_window: 262144, supports_vision: 1 }),
  c('requesty', 'nvidia/nemotron-3-nano-30b-a3b', 'Nemotron 3 Nano 30B (Requesty)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, rpd_limit: 200, context_window: 262144 }),
  c('requesty', 'mistral/leanstral-1-5', 'Mistral Leanstral 1.5 (Requesty)', { intelligence_rank: 5, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, rpd_limit: 200, context_window: 131072 }),
  c('requesty', 'nvidia/muse-glimmer-30b', 'Muse Glimmer 30B (Requesty)', { intelligence_rank: 4, speed_rank: 3, size_label: 'Medium', rpm_limit: 20, rpd_limit: 200, context_window: 131072 }),
  c('requesty', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'Nemotron 3.5 Lightning (Requesty)', { intelligence_rank: 4, speed_rank: 2, size_label: 'Medium', rpm_limit: 20, rpd_limit: 200, context_window: 262144 }),
  c('requesty', 'nvidia/nemotron-3-ultra-550b-a55b', 'Nemotron 3 Ultra 550B (Requesty)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', rpm_limit: 20, rpd_limit: 200, context_window: 262144 }),

  // Sail Research
  c('sail', 'moonshotai/Kimi-K3', 'Kimi K3 (Sail)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 262144 }),
  c('sail', 'zai-org/GLM-5.3', 'GLM 5.3 (Sail)', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', context_window: 200000 }),
  c('sail', 'zai-org/GLM-5.3-Flash', 'GLM 5.3 Flash (Sail)', { intelligence_rank: 4, speed_rank: 3, context_window: 200000 }),
  c('sail', 'deepseek-ai/DeepSeek-V4.1-Flash-1017', 'DeepSeek V4.1 Flash (Sail)', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
  c('sail', 'deepseek-ai/DeepSeek-V4-Pro-0813', 'DeepSeek V4 Pro (Sail)', { intelligence_rank: 2, speed_rank: 5, size_label: 'Frontier', context_window: 131072 }),
  c('sail', 'google/gemma-4-31B-it', 'Gemma 4 31B IT (Sail)', { intelligence_rank: 4, speed_rank: 4, size_label: 'Large', context_window: 262144, supports_vision: 1 }),

  // SEA-LION (AI Singapore)
  c('sealion', 'aisingapore/Qwen-SEA-LION-v4.5-27B-IT', 'Qwen SEA-LION v4.5 27B', { intelligence_rank: 5, speed_rank: 4, size_label: 'Medium', rpm_limit: 10, context_window: 131072 }),
  c('sealion', 'aisingapore/Llama-SEA-LION-v3.5-70B-R', 'Llama SEA-LION v3.5 70B', { intelligence_rank: 5, speed_rank: 4, rpm_limit: 10, context_window: 131072 }),
  c('sealion', 'aisingapore/SEA-Guard', 'SEA-Guard', { intelligence_rank: 7, speed_rank: 2, size_label: 'Small', rpm_limit: 10, context_window: 32768 }),

  // Volcengine Ark
  c('volcengine', 'doubao-seed-2-1-pro-260915', 'Doubao Seed 2.1 Pro', { intelligence_rank: 2, speed_rank: 4, size_label: 'Frontier', rpm_limit: 500, tpm_limit: 1000000, context_window: 262144 }),
  c('volcengine', 'doubao-seed-2-1-turbo-260628', 'Doubao Seed 2.1 Turbo', { intelligence_rank: 4, speed_rank: 2, rpm_limit: 500, tpm_limit: 1000000, context_window: 262144 }),
  c('volcengine', 'doubao-seed-evolving', 'Doubao Seed Evolving', { intelligence_rank: 3, speed_rank: 4, size_label: 'Frontier', rpm_limit: 500, tpm_limit: 1000000, context_window: 262144 }),

  // iFlytek Spark
  c('xfyun', 'lite', 'Spark Lite', { intelligence_rank: 7, speed_rank: 3, size_label: 'Small', context_window: 131072 }),

  // Zhipu
  c('zhipu', 'glm-4-flash-250414', 'GLM-4 Flash (250414)', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', context_window: 131072 }),
  c('zhipu', 'glm-4.1v-thinking-flash', 'GLM-4.1V Thinking Flash', { intelligence_rank: 5, speed_rank: 4, context_window: 65536, supports_vision: 1 }),
  c('zhipu', 'glm-4v-flash', 'GLM-4V Flash', { intelligence_rank: 6, speed_rank: 3, size_label: 'Medium', context_window: 16384, supports_vision: 1 }),

  // Zro
  c('zro', 'deepseek-v4.1-flash', 'DeepSeek V4.1 Flash (Zro)', { intelligence_rank: 3, speed_rank: 3, context_window: 131072 }),
];

const EMBEDDING_SEEDS: readonly EmbeddingSeed[] = [
  // Jina AI
  { family: 'jina-embeddings-v5-text-small', platform: 'jina', model_id: 'jina-embeddings-v5-text-small', display_name: 'Jina Embeddings v5 Text Small', dimensions: 1024, max_input_tokens: 32768, priority: 1, quota_label: '100 RPM · Free credit' },
  { family: 'jina-embeddings-v5-text-nano', platform: 'jina', model_id: 'jina-embeddings-v5-text-nano', display_name: 'Jina Embeddings v5 Text Nano', dimensions: 768, max_input_tokens: 32768, priority: 1, quota_label: '100 RPM · Free credit' },
  { family: 'jina-embeddings-v5-omni-small', platform: 'jina', model_id: 'jina-embeddings-v5-omni-small', display_name: 'Jina Embeddings v5 Omni Small', dimensions: 1024, max_input_tokens: 32768, priority: 1, quota_label: '100 RPM · Free credit' },
  { family: 'jina-embeddings-v3', platform: 'jina', model_id: 'jina-embeddings-v3', display_name: 'Jina Embeddings v3', dimensions: 1024, max_input_tokens: 8192, priority: 1, quota_label: '100 RPM · Free credit' },

  // Voyage AI
  { family: 'voyage-4-large', platform: 'voyage', model_id: 'voyage-4-large', display_name: 'Voyage 4 Large', dimensions: 1024, max_input_tokens: 32000, priority: 1, quota_label: '200M free tokens' },
  { family: 'voyage-4', platform: 'voyage', model_id: 'voyage-4', display_name: 'Voyage 4', dimensions: 1024, max_input_tokens: 32000, priority: 1, quota_label: '200M free tokens' },
  { family: 'voyage-4-lite', platform: 'voyage', model_id: 'voyage-4-lite', display_name: 'Voyage 4 Lite', dimensions: 1024, max_input_tokens: 32000, priority: 1, quota_label: '200M free tokens' },
  { family: 'voyage-code-3', platform: 'voyage', model_id: 'voyage-code-3', display_name: 'Voyage Code 3', dimensions: 1024, max_input_tokens: 32000, priority: 1, quota_label: '200M free tokens' },

  // Inpherio
  { family: 'qwen3-embedding-0.6b', platform: 'inpherio', model_id: 'qwen3-embedding:0.6b', display_name: 'Qwen3 Embedding 0.6B (Inpherio)', dimensions: 1024, max_input_tokens: 32768, priority: 2, quota_label: '50 calls/hr · 100/day' },
  { family: 'embeddinggemma-2', platform: 'inpherio', model_id: 'embeddinggemma-2:270m', display_name: 'EmbeddingGemma 2 270M (Inpherio)', dimensions: 768, max_input_tokens: 2048, priority: 2, quota_label: '50 calls/hr · 100/day' },

  // OVH & SEA-LION
  { family: 'bge-m3', platform: 'ovh', model_id: 'bge-m3', display_name: 'BGE-M3 (OVH Keyless)', dimensions: 1024, max_input_tokens: 8192, priority: 3, quota_label: '2 RPM anonymous' },
  { family: 'sea-lion-modernbert-embedding-600m', platform: 'sealion', model_id: 'aisingapore/SEA-LION-ModernBERT-Embedding-600M', display_name: 'SEA-LION ModernBERT Embedding 600M', dimensions: 768, max_input_tokens: 8192, priority: 1, quota_label: '10 RPM' },
];

const MEDIA_SEEDS: readonly MediaSeed[] = [
  // Cloudflare
  { platform: 'cloudflare', model_id: '@cf/black-forest-labs/flux-2-dev', display_name: 'FLUX.2 Dev (Cloudflare)', modality: 'image', priority: 1, quota_label: '10K neurons/day', meta_json: JSON.stringify({ requestStyle: 'multipart' }) },
  { platform: 'cloudflare', model_id: '@cf/openai/whisper-large-v3-turbo', display_name: 'Whisper Large v3 Turbo (Cloudflare)', modality: 'transcription', priority: 1, quota_label: '10K neurons/day', meta_json: JSON.stringify({ requestStyle: 'json' }) },

  // Groq Whisper
  { platform: 'groq', model_id: 'whisper-large-v3', display_name: 'Whisper Large v3 (Groq)', modality: 'transcription', priority: 1, quota_label: '20 RPM · Free', meta_json: null },
  { platform: 'groq', model_id: 'whisper-large-v3-turbo', display_name: 'Whisper Large v3 Turbo (Groq)', modality: 'transcription', priority: 2, quota_label: '20 RPM · Free', meta_json: null },

  // OVH Speech & Transcription (anonymous keyless)
  { platform: 'ovh', model_id: 'whisper-large-v3-turbo', display_name: 'Whisper Large v3 Turbo (OVH Keyless)', modality: 'transcription', priority: 3, quota_label: '2 RPM anonymous', meta_json: null },
  { platform: 'ovh', model_id: 'solaria-3', display_name: 'Solaria 3 STT (OVH Keyless)', modality: 'transcription', priority: 4, quota_label: '2 RPM anonymous', meta_json: null },
  { platform: 'ovh', model_id: 'nvr-tts-en-us', display_name: 'NVIDIA Riva TTS EN-US (OVH Keyless)', modality: 'audio', priority: 1, quota_label: '2 RPM anonymous', meta_json: null },
  { platform: 'ovh', model_id: 'nvr-tts-de-de', display_name: 'NVIDIA Riva TTS DE-DE (OVH Keyless)', modality: 'audio', priority: 2, quota_label: '2 RPM anonymous', meta_json: null },
  { platform: 'ovh', model_id: 'nvr-tts-es-es', display_name: 'NVIDIA Riva TTS ES-ES (OVH Keyless)', modality: 'audio', priority: 3, quota_label: '2 RPM anonymous', meta_json: null },
  { platform: 'ovh', model_id: 'nvr-tts-it-it', display_name: 'NVIDIA Riva TTS IT-IT (OVH Keyless)', modality: 'audio', priority: 4, quota_label: '2 RPM anonymous', meta_json: null },
];

type Row = Record<string, unknown>;

interface RollbackSnapshot {
  models: Row[];
  fallback_config: Row[];
  profile_models: Row[];
  embedding_models: Row[];
  media_models: Row[];
}

export function up(db: Db): void {
  const rollback = db.prepare('SELECT value FROM settings WHERE key = ?').get(ROLLBACK_SETTING_KEY) as { value: string } | undefined;
  if (rollback) {
    const snap = JSON.parse(rollback.value) as RollbackSnapshot;
    const insertRow = (table: keyof RollbackSnapshot) => {
      for (const row of snap[table] ?? []) {
        const cols = Object.keys(row);
        if (cols.length === 0) continue;
        db.prepare(`INSERT OR IGNORE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
          .run(...cols.map(col => row[col]));
      }
    };
    insertRow('models');
    insertRow('fallback_config');
    insertRow('profile_models');
    insertRow('embedding_models');
    insertRow('media_models');
    db.prepare('DELETE FROM settings WHERE key = ?').run(ROLLBACK_SETTING_KEY);
    return;
  }

  const insertChat = db.prepare(`
    INSERT OR IGNORE INTO models
      (platform, model_id, display_name, intelligence_rank, speed_rank, size_label,
       rpm_limit, rpd_limit, tpm_limit, tpd_limit, monthly_token_budget, context_window,
       supports_vision, supports_tools, enabled, source, endpoint_scope)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'catalog', '')
  `);

  for (const s of CHAT_SEEDS) {
    insertChat.run(
      s.platform, s.model_id, s.display_name, s.intelligence_rank, s.speed_rank, s.size_label,
      s.rpm_limit, s.rpd_limit, s.tpm_limit, s.tpd_limit, s.monthly_token_budget, s.context_window,
      s.supports_vision ?? 0, s.supports_tools ?? 1,
    );
  }

  // Backfill fallback_config for any newly inserted models
  const missingFb = db.prepare(`
    SELECT m.id FROM models m
    LEFT JOIN fallback_config f ON f.model_db_id = m.id
    WHERE f.id IS NULL
    ORDER BY m.intelligence_rank ASC, m.id ASC
  `).all() as { id: number }[];
  if (missingFb.length > 0) {
    const maxFb = (db.prepare('SELECT COALESCE(MAX(priority), 0) AS m FROM fallback_config').get() as { m: number }).m;
    const addFb = db.prepare('INSERT INTO fallback_config (model_db_id, priority, enabled) VALUES (?, ?, 1)');
    missingFb.forEach((row, i) => addFb.run(row.id, maxFb + i + 1));
  }

  // Backfill profile_models for every profile whose chain lacks these models
  const profiles = db.prepare('SELECT id FROM profiles ORDER BY id ASC').all() as { id: number }[];
  const missingProfile = db.prepare(`
    SELECT f.model_db_id, f.enabled
      FROM fallback_config f
      LEFT JOIN profile_models pm ON pm.profile_id = ? AND pm.model_db_id = f.model_db_id
     WHERE pm.id IS NULL
     ORDER BY f.priority ASC, f.model_db_id ASC
  `);
  const maxProfilePri = db.prepare('SELECT COALESCE(MAX(priority), 0) AS m FROM profile_models WHERE profile_id = ?');
  const addProfile = db.prepare('INSERT OR IGNORE INTO profile_models (profile_id, model_db_id, priority, enabled) VALUES (?, ?, ?, ?)');
  for (const p of profiles) {
    const rows = missingProfile.all(p.id) as { model_db_id: number; enabled: number }[];
    if (rows.length === 0) continue;
    const base = (maxProfilePri.get(p.id) as { m: number }).m;
    rows.forEach((r, idx) => addProfile.run(p.id, r.model_db_id, base + idx + 1, r.enabled));
  }

  const insertEmbed = db.prepare(`
    INSERT OR IGNORE INTO embedding_models
      (family, platform, model_id, display_name, dimensions, max_input_tokens, priority, enabled, quota_label, source)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 'catalog')
  `);
  for (const e of EMBEDDING_SEEDS) {
    insertEmbed.run(
      e.family, e.platform, e.model_id, e.display_name, e.dimensions,
      e.max_input_tokens, e.priority, e.quota_label,
    );
  }

  const insertMedia = db.prepare(`
    INSERT OR IGNORE INTO media_models
      (platform, model_id, display_name, modality, priority, enabled, quota_label, meta_json, source, endpoint_scope)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?, 'catalog', '')
  `);
  for (const md of MEDIA_SEEDS) {
    insertMedia.run(
      md.platform, md.model_id, md.display_name, md.modality, md.priority,
      md.quota_label, md.meta_json ?? null,
    );
  }
}

export function down(db: Db): void {
  const selectChat = db.prepare("SELECT * FROM models WHERE platform = ? AND model_id = ? AND endpoint_scope = ''");
  const modelRows: Row[] = [];
  for (const s of CHAT_SEEDS) {
    const r = selectChat.get(s.platform, s.model_id) as Row | undefined;
    if (r) modelRows.push(r);
  }
  const modelIds = modelRows.map(r => Number(r.id));
  const fbRows: Row[] = [];
  const pmRows: Row[] = [];
  if (modelIds.length > 0) {
    const placeholders = modelIds.map(() => '?').join(',');
    fbRows.push(...(db.prepare(`SELECT * FROM fallback_config WHERE model_db_id IN (${placeholders})`).all(...modelIds) as Row[]));
    pmRows.push(...(db.prepare(`SELECT * FROM profile_models WHERE model_db_id IN (${placeholders})`).all(...modelIds) as Row[]));
  }

  const selectEmbed = db.prepare('SELECT * FROM embedding_models WHERE platform = ? AND model_id = ?');
  const embedRows: Row[] = [];
  for (const e of EMBEDDING_SEEDS) {
    const r = selectEmbed.get(e.platform, e.model_id) as Row | undefined;
    if (r) embedRows.push(r);
  }

  const selectMedia = db.prepare("SELECT * FROM media_models WHERE platform = ? AND model_id = ? AND endpoint_scope = ''");
  const mediaRows: Row[] = [];
  for (const md of MEDIA_SEEDS) {
    const r = selectMedia.get(md.platform, md.model_id) as Row | undefined;
    if (r) mediaRows.push(r);
  }

  const snap: RollbackSnapshot = {
    models: modelRows,
    fallback_config: fbRows,
    profile_models: pmRows,
    embedding_models: embedRows,
    media_models: mediaRows,
  };

  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(ROLLBACK_SETTING_KEY, JSON.stringify(snap));

  if (modelIds.length > 0) {
    const placeholders = modelIds.map(() => '?').join(',');
    db.prepare(`DELETE FROM profile_models WHERE model_db_id IN (${placeholders})`).run(...modelIds);
    db.prepare(`DELETE FROM fallback_config WHERE model_db_id IN (${placeholders})`).run(...modelIds);
    db.prepare(`DELETE FROM models WHERE id IN (${placeholders})`).run(...modelIds);
  }
  const delEmbed = db.prepare('DELETE FROM embedding_models WHERE platform = ? AND model_id = ?');
  for (const e of EMBEDDING_SEEDS) delEmbed.run(e.platform, e.model_id);

  const delMedia = db.prepare("DELETE FROM media_models WHERE platform = ? AND model_id = ? AND endpoint_scope = ''");
  for (const md of MEDIA_SEEDS) delMedia.run(md.platform, md.model_id);
}
