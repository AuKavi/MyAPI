import type { ApiKeyModel, Platform, ProviderQuotaState } from '../../../../shared/types'
import type { ProviderChecklistEntry } from '@/lib/api'
import { ExternalLink } from 'lucide-react'
import { useI18n } from '@/i18n'
import { SEARCH_PROVIDERS } from '@/lib/search'

// Small "Get API key" external link shown next to a provider (#137).
export function GetKeyLink({ url }: { url: string }) {
  const { t } = useI18n()
  if (!url) return null
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
    >
      {t('keys.getApiKey')}
      <ExternalLink className="size-3" />
    </a>
  )
}

export interface PlatformEntry {
  value: Platform
  label: string
  url: string
  keyless?: boolean
  hidden?: boolean
  cardName?: string
  apiUrl?: string
  description?: string
  rateMeta?: string
}

// `url` points to each provider's key-management / signup page so the Keys page
// can show a "Get API key" shortcut (#137). OpenCode Zen's key is free from
// opencode.ai/auth — no card needed; billing only applies to paid models (#128).
// `keyless: true` providers (Kilo, OVH, LLM7, AI Horde) need no API key but accept
// one (#1331): the key field is optional, a blank submit stores a sentinel so
// routing treats the platform as configured and calls go out anonymously, and
// a real key is stored and sent like any other.
// `hidden: true` providers have unavailable free signup/key creation: they are
// not offered to new users (add/import/add-model pickers, setup checklist), but an
// existing key still shows with its label so it can be edited or removed.
export const PLATFORMS: PlatformEntry[] = [
  { value: 'aclide', label: 'ACLIDE (shared monthly credits)', url: 'https://aclide.com/en/dashboard/api-keys', hidden: true },
  { value: 'speka', label: 'Speka ($1 shared monthly credits)', url: 'https://speka.me/dashboard/keys', apiUrl: 'https://api.speka.me/v1', description: 'OpenAI-compatible chat and embeddings gateway with $1 shared monthly credit.', rateMeta: '$1/mo shared credits · No credit card' },
  { value: 'kenari', label: 'Kenari (shared daily free chat and images)', url: 'https://kenari.id', description: 'Renewable daily allowance for free chat and image generation routes.', rateMeta: 'Daily free quota · No credit card' },
  { value: 'kiosapi', label: 'KiosAPI (shared daily free chat)', url: 'https://kiosapi.id/dashboard/keys', apiUrl: 'https://api.kiosapi.id/v1', description: 'OpenAI-compatible gateway offering 50 daily free requests shared across models.', rateMeta: '5 RPM · 50 RPD · No credit card' },
  { value: 'beatapi', label: 'BeatAPI (JEV decisions; temporary free offer)', url: 'https://beatapi.io', description: 'Structured JEV decision routing endpoint with promotional free capacity.', rateMeta: 'Decision API · Promotional free quota' },
  // #1804: decision-only and keyless. Listed here so the Keys page can add the
  // anonymous sentinel the decision router needs to consider them configured.
  { value: 'halx', label: 'HAL-X (keyless decisions)', url: 'https://hal-x.ai', keyless: true, description: 'Keyless anonymous decision engine endpoint for routing classifiers.', rateMeta: 'Keyless · Decisions API · No credit card' },
  { value: 'aisense', label: 'AI SENSE (keyless decisions)', url: 'https://www.aisense.no/free-public-api-decide-api-endpoint', keyless: true, description: 'Public zero-key decision endpoint for lightweight classification calls.', rateMeta: 'Keyless · Decisions API · No credit card' },
  { value: 'classifierdev', label: 'classifier.dev (keyless decisions)', url: 'https://classifier.dev/developers', keyless: true, description: 'Keyless classification endpoint; optional API key raises limits.', rateMeta: 'Keyless · Decisions API · No credit card' },
  { value: 'tanod', label: 'Tanod (keyless, shared daily calls)', url: 'https://tanod.dev/pricing/', keyless: true, description: 'Keyless decision endpoint with a shared daily call allowance.', rateMeta: 'Keyless · Shared daily quota · No credit card' },
  { value: 'nutrient', label: 'Nutrient (use Free with paid overages off)', url: 'https://dashboard.nutrient.io', description: 'Structured document & classification API with a recurring free plan.', rateMeta: 'Free plan (overages off) · No credit card' },
  { value: 'apinex', label: 'APINex (shared daily free chat and decisions)', url: 'https://apinex.bond/keys', description: 'OpenAI-compatible free chat and decision routing gateway.', rateMeta: 'Daily free allowance · No credit card' },
  { value: 'onomeo', label: 'onomeo (30 free calls / 5 hours, shared)', url: 'https://onomeo.com/dashboard', description: 'Rolling 5-hour free inference quota shared across open models.', rateMeta: '30 req / 5 hr · No credit card' },
  { value: 'iteracompute', label: 'IteraCompute (30M free tokens / month, shared)', url: 'https://iteracompute.com/free/', description: 'OpenAI-compatible gateway with 30M free tokens per month across free routes.', rateMeta: '30M tokens/mo · No credit card' },
  { value: 'typhoon', label: 'Typhoon (free research API)', url: 'https://playground.opentyphoon.ai', apiUrl: 'https://api.opentyphoon.ai/v1', description: 'SCB 10X Thai & bilingual research API for chat, reasoning, and speech recognition.', rateMeta: '200 RPM (5 req/s) · No credit card' },
  { value: 'plugsky', label: 'Plugsky (free chat aliases)', url: 'https://plugsky.com/dashboard', apiUrl: 'https://api.plugsky.com/v1', description: 'OpenAI-compatible gateway with permanent free chat model aliases.', rateMeta: '30 RPM · 100–500 RPD · No credit card' },
  { value: 'inferbase', label: 'Inferbase (shared monthly and daily allowance)', url: 'https://inferbase.ai', apiUrl: 'https://api.inferbase.ai/v1', description: 'Managed OpenAI-compatible gateway offering 100 daily / 5,000 monthly free requests.', rateMeta: '100 RPD · 5,000 req/mo · 1M ctx · No credit card' },
  { value: 'simplellm', label: 'SimpleLLM (shared hourly and daily free quota)', url: 'https://app.simplellm.eu', apiUrl: 'https://api.simplellm.eu/v1', description: 'EU-based OpenAI-compatible gateway with hourly and daily free allowances.', rateMeta: 'Hourly & daily free quota · No credit card' },
  { value: 'llmtr', label: 'LLMTR (daily free-model quotas)', url: 'https://llmtr.com', apiUrl: 'https://llmtr.com/v1', description: 'Daily per-model free token allowances across open preview and chat routes.', rateMeta: '200K+ tokens/day · 1M ctx · No credit card' },
  { value: 'gizmo', label: 'Gizmo (monthly free-model requests)', url: 'https://gizmoplatforms.com/developers', description: 'Developer inference platform with recurring monthly free request allowances.', rateMeta: 'Monthly free requests · No credit card' },
  { value: 'blockrun', label: 'BlockRun (zero-priced models)', url: 'https://user.blockrun.ai/dashboard/keys', description: 'Zero-priced model router across curated free chat routes.', rateMeta: 'Zero-cost routes · No credit card' },
  { value: 'moondream', label: 'Moondream ($5 shared monthly credits)', url: 'https://moondream.ai/c/cloud/api-keys', description: 'Hosted Moondream vision-language API with $5 recurring monthly credits.', rateMeta: '$5/mo shared credits · Vision · No credit card' },
  { value: 'jamai', label: 'JamAI Base (monthly ELLM allowance)', url: 'https://cloud.jamaibase.com', description: 'Project-scoped (projectId:PAT) OpenAI-compatible cloud with monthly free credits.', rateMeta: 'Monthly ELLM credits · No credit card' },
  { value: 'nabh', label: 'nabh.cloud (50 shared monthly credits)', url: 'https://app.nabh.cloud', description: 'Shared monthly free credits across open chat endpoints.', rateMeta: '50 credits/mo · No credit card' },
  { value: 'zro', label: 'Zro / MoonMath.ai (shared daily free usage)', url: 'https://zro.moonmath.ai/api-keys', cardName: 'Zro (MoonMath.ai)', apiUrl: 'https://zro.moonmath.ai/v1', description: 'Daily resetting free usage across Flash reasoning and chat models.', rateMeta: 'Daily free reset · Flash models · No credit card' },
  { value: 'novai', label: 'NovAI (daily free chat + video quota)', url: 'https://aiapi-pro.com', description: 'Daily free quota covering chat completions and generative video routes.', rateMeta: 'Daily chat + video · No credit card' },
  { value: 'apify', label: 'Apify (Free plan · shared monthly credit for video, images and embeddings)', url: 'https://console.apify.com/settings/integrations', cardName: 'Apify', description: 'Monthly free credit usable across hosted media, image, video, and embedding actors.', rateMeta: 'Monthly free credit · Multimodal · No credit card' },
  { value: 'varosity', label: 'Varosity (one-time $1.50 starter credit)', url: 'https://varosity.ai/app/keys/api-keys', cardName: 'Varosity', description: 'Developer inference gateway with a $1.50 starter grant across free-listed models.', rateMeta: '$1.50 starter credit · No credit card' },
  { value: 'speechflow', label: 'SpeechFlow (file transcription)', url: 'https://speechflow.io', description: 'Multilingual speech-to-text transcription API using keyId:keySecret credentials.', rateMeta: 'Free transcription quota · keyId:keySecret' },
  { value: 'sttai', label: 'STT.ai (file transcription, optional key)', url: 'https://stt.ai/account/#tab-api', keyless: true, cardName: 'STT.ai', description: 'Zero-config speech transcription gateway with optional personal API key.', rateMeta: 'Keyless · Audio transcription · No credit card' },
  { value: 'meldport', label: 'Meldport (monthly free tokens)', url: 'https://console.meldport.com', description: 'Monthly renewable free token allowance across hosted open models.', rateMeta: 'Monthly free tokens · No credit card' },
  { value: 'rime', label: 'Rime (shared monthly TTS / transcription credits)', url: 'https://app.rime.ai', description: 'Low-latency text-to-speech voice API with recurring monthly free credits.', rateMeta: 'Monthly TTS credits · No credit card' },
  { value: 'typecast', label: 'Typecast (15K credits/month; non-commercial, attribution required)', url: 'https://studio.typecast.ai/developers/api', cardName: 'Typecast', description: 'Expressive AI voice synthesis with 15K monthly free non-commercial credits.', rateMeta: '15K credits/mo · Non-commercial · Attribution required' },
  { value: 'cartesia', label: 'Cartesia (20K shared credits/month; non-commercial Free plan)', url: 'https://play.cartesia.ai/keys', cardName: 'Cartesia', description: 'Sonic ultra-low-latency TTS API with 20K monthly free credits.', rateMeta: '20K credits/mo · Non-commercial · No credit card' },
  { value: 'silvr', label: 'SilvR AI ($3.50 shared daily allowance)', url: 'https://dashboard.silvrai.net', cardName: 'SilvR AI', description: 'OpenAI-compatible gateway providing a $3.50 recurring daily allowance.', rateMeta: '$3.50 daily allowance · No credit card' },
  { value: 'freetts', label: 'FreeTTS (personal use only; watermarked TTS)', url: 'https://freetts.org/dashboard?section=api-keys', cardName: 'FreeTTS', description: 'Personal BYOK speech synthesis endpoint with monthly free character allowance.', rateMeta: 'Personal use · Watermarked TTS · No credit card' },
  { value: 'voidai', label: 'VoidAI (daily credits; verified Discord required)', url: 'https://voidai.app/dashboard/settings', cardName: 'VoidAI', description: 'Community OpenAI-compatible gateway with renewing daily free credits.', rateMeta: 'Daily credits · Discord verification · No credit card' },
  { value: 'meganova', label: 'MegaNova (interactive only; turn off paid overages)', url: 'https://console.meganova.ai', cardName: 'MegaNova AI', apiUrl: 'https://api.meganova.ai/v1', description: 'Tier 1 free-model gateway serving 50–500 RPD at up to 200 RPM.', rateMeta: '20–200 RPM · 50–500 RPD · 131K ctx · No credit card' },
  { value: 'munito', label: 'Munito AI (daily free chat; use an unfunded, phone-verified account)', url: 'https://console.munito.ai/keys', cardName: 'Munito AI', description: 'Daily free chat gateway with recurring quotas for verified accounts.', rateMeta: 'Daily free quota · Phone verification' },
  { value: 'gonka', label: 'Gonka Broker (~1M free tokens/month)', url: 'https://app.gonkabroker.com/signup', cardName: 'Gonka Broker', apiUrl: 'https://proxy.gonkabroker.com/v1', description: 'Decentralized OpenAI-compatible broker granting ~1M free tokens monthly.', rateMeta: '~1M tokens/mo · 1M ctx · Phone verification' },
  { value: 'freeinference', label: 'FreeInference (research; requests logged)', url: 'https://freeinference.org', cardName: 'FreeInference', apiUrl: 'https://freeinference.org/v1', description: 'OpenAI-compatible research gateway with generous free quotas (requests logged).', rateMeta: 'Generous quota · 1M ctx · No credit card' },
  { value: 'freemodel', label: 'FreeModel (monthly allowance; Telegram verification)', url: 'https://freemodel.in/dashboard', cardName: 'FreeModel', description: 'Personal BYOK free-model gateway with recurring monthly allowance.', rateMeta: 'Monthly allowance · Telegram verification' },
  { value: 'google', label: 'Google AI Studio', url: 'https://aistudio.google.com/apikey', cardName: 'Google Gemini', apiUrl: 'https://generativelanguage.googleapis.com/v1beta', description: 'Google Gemini with 1M context, native Search Grounding & Gemma 4. Add multiple keys for rotation.', rateMeta: '15 RPM · 500–1,500 RPD per key · 1M ctx · No credit card' },
  { value: 'groq', label: 'Groq', url: 'https://console.groq.com/keys', cardName: 'Groq', apiUrl: 'https://api.groq.com/openai/v1', description: 'Ultra-low-latency LPU inference with generous no-card developer free tier.', rateMeta: '30–60 RPM · 1,000–14,400 RPD · 6K–12K TPM · 131K ctx · No credit card' },
  { value: 'cerebras', label: 'Cerebras', url: 'https://cloud.cerebras.ai', cardName: 'Cerebras', apiUrl: 'https://api.cerebras.ai/v1', description: 'Wafer-scale engine delivering 1,000+ tok/s on Qwen, Llama, GLM, and GPT-OSS.', rateMeta: '5–30 RPM · 1M tokens/day free · 131K ctx · No credit card' },
  { value: 'sail', label: 'Sail Research ($5 monthly with payment method)', url: 'https://app.sailresearch.com', cardName: 'Sail Research', apiUrl: 'https://api.sailresearch.com/v1', description: 'Background Responses API provider with $5 recurring monthly credits.', rateMeta: '$5/mo credits · Card required for grant' },
  { value: 'electronhub', label: 'ElectronHub (shared weekly credits)', url: 'https://app.electronhub.ai', cardName: 'ElectronHub', description: 'Aggregated AI gateway with renewing weekly free credits.', rateMeta: 'Weekly free credits · No credit card' },
  { value: 'experiential', label: 'Experiential Labs (shared monthly credits)', url: 'https://platform.experientiallabs.ai', cardName: 'Experiential Labs', apiUrl: 'https://api.experientiallabs.ai/v1', description: 'OpenAI-compatible endpoint with shared monthly free credits.', rateMeta: 'Monthly free credits · No credit card' },
  { value: 'router9', label: 'Router9 (shared monthly credits)', url: 'https://www.router9.com', cardName: 'Router9', description: 'Hosted model router providing recurring monthly free credits.', rateMeta: 'Monthly free credits · No credit card' },
  { value: 'septor', label: 'Septor Labs (daily free-model quota)', url: 'https://septorlabs.com/dashboard', cardName: 'Septor Labs', apiUrl: 'https://api.septorlabs.com/v1', description: 'Daily free-model quota across curated OpenAI-compatible routes.', rateMeta: 'Daily free quota · No credit card' },
  { value: 'clod', label: 'CLōD (shared daily free requests)', url: 'https://app.clod.io', cardName: 'CLōD', apiUrl: 'https://api.clod.io/v1', description: 'Multi-provider gateway with shared daily free request capacity.', rateMeta: 'Daily free requests · No credit card' },
  { value: 'speechify', label: 'Speechify (monthly free TTS characters)', url: 'https://platform.speechify.ai', cardName: 'Speechify', description: 'High-clarity neural TTS endpoint with monthly free character quota.', rateMeta: 'Monthly free TTS chars · No credit card' },
  { value: 'freeai', label: 'Free.ai (speech, transcription and embeddings)', url: 'https://free.ai/account/#api-keys', cardName: 'Free.ai', description: 'Shared 30K tokens/day & 1K req/mo across speech, transcription, and embeddings.', rateMeta: '30K TPD · 1K req/mo · No credit card' },
  { value: 'roboflow', label: 'Roboflow (CLIP embeddings; shared monthly credits)', url: 'https://app.roboflow.com', cardName: 'Roboflow', description: 'Hosted CLIP multimodal embeddings with shared monthly free credits.', rateMeta: 'Monthly credits · CLIP embeddings · No credit card' },
  { value: 'blaze', label: 'BlazeAPI (daily free tokens; Discord verification)', url: 'https://blazeapi.org/dashboard', cardName: 'BlazeAPI', description: 'Daily free token pool across popular open weights.', rateMeta: 'Daily free tokens · Discord verification' },
  { value: 'lucidity', label: 'Lucidity Composite (daily free-model requests)', url: 'https://composite.lucidity.sh', cardName: 'Lucidity Composite', apiUrl: 'https://composite.lucidity.sh/v1', description: 'OpenAI-compatible composite router with daily free-model request quota.', rateMeta: 'Daily free requests · No credit card' },
  { value: 'airforce', label: 'Api.Airforce (daily free requests; 1 per minute)', url: 'https://api.airforce', cardName: 'Api.Airforce', apiUrl: 'https://api.airforce/v1', description: 'Community OpenAI-compatible gateway with daily free requests.', rateMeta: '1 RPM · Daily free quota · No credit card' },
  { value: 'dreamprompting', label: 'DreamPrompting (rolling 24h free tokens and requests)', url: 'https://dreamprompting.com', cardName: 'DreamPrompting', apiUrl: 'https://dreamprompting.com/api/v1', description: 'OpenAI-compatible gateway with rolling 24h free tokens and requests.', rateMeta: '24h rolling free quota · No credit card' },
  { value: 'waterfall', label: 'Waterfall (community free models)', url: 'https://getwaterfall.org', apiUrl: 'https://api.getwaterfall.org/v1', hidden: true, description: 'Community free-model gateway for existing keys.', rateMeta: 'Community free tier · Legacy key' },
  { value: 'logfare', label: 'Logfare (fair-use free models)', url: 'https://logfare.ai', cardName: 'Logfare', apiUrl: 'https://logfare.ai/v1', description: 'OpenAI-compatible endpoint exposing fair-use free model routes.', rateMeta: 'Fair-use quota · No credit card' },
  { value: 'bai', label: 'B.AI (promotional free model)', url: 'https://b.ai', cardName: 'B.AI', apiUrl: 'https://api.b.ai/v1', description: 'OpenAI-compatible gateway with 0-credit promotional models.', rateMeta: 'Promotional 0-credit models · No credit card' },
  { value: 'radeon', label: 'AMD Radeon Cloud (free shared models)', url: 'https://developer.amd.com.cn/radeon/tokenfactory', cardName: 'AMD Radeon Cloud', apiUrl: 'https://developer.amd.com.cn/radeon/api/v1', description: 'AMD TokenFactory shared inference cluster with daily points allowance.', rateMeta: '20 RPM · Daily points reset · Phone verification' },
  { value: 'nvidia', label: 'NVIDIA NIM', url: 'https://build.nvidia.com/settings/api-keys', cardName: 'NVIDIA NIM', apiUrl: 'https://integrate.api.nvidia.com/v1', description: 'Enterprise-scale hosted open models including DeepSeek, Kimi, Qwen3-Coder, and Nemotron.', rateMeta: 'Recurring 40 RPM free eval tier · 1M ctx · No credit card' },
  { value: 'mistral', label: 'Mistral', url: 'https://console.mistral.ai/api-keys/', cardName: 'Mistral AI (La Plateforme)', apiUrl: 'https://api.mistral.ai/v1', description: 'First-party Mistral, Codestral, Pixtral & Magistral models with recurring Experiment tier.', rateMeta: '1 RPS · 500K TPM · 1B tokens/mo Experiment · 128K ctx · No credit card' },
  { value: 'openrouter', label: 'OpenRouter', url: 'https://openrouter.ai/keys', cardName: 'OpenRouter', apiUrl: 'https://openrouter.ai/api/v1', description: 'Single API key for 20+ zero-cost :free frontier models across major labs.', rateMeta: '20 RPM · 50–1,000 RPD (:free pool) · 1M ctx · No credit card' },
  { value: 'cohere', label: 'Cohere', url: 'https://dashboard.cohere.com/api-keys', cardName: 'Cohere', apiUrl: 'https://api.cohere.ai/compatibility/v1', description: 'Command A, Aya Vision, and Embed v4 models on a recurring Trial key.', rateMeta: '20 RPM · 1,000 calls/mo trial · 256K ctx · No credit card' },
  { value: 'cloudflare', label: 'Cloudflare Workers AI', url: 'https://dash.cloudflare.com', cardName: 'Cloudflare Workers AI', apiUrl: 'https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1', description: 'Edge-deployed Llama, Qwen, Mistral & Whisper models (account_id:api_token).', rateMeta: '10,000 neurons/day · 262K ctx · No credit card' },
  { value: 'zhipu', label: 'Zhipu AI (Z.ai)', url: 'https://z.ai/manage-apikey/apikey-list', cardName: 'Z.AI / Zhipu GLM', apiUrl: 'https://api.z.ai/api/paas/v4', description: 'First-party GLM-4.7-Flash and Z.AI endpoints supporting both global and domestic keys.', rateMeta: '~1 RPS · ~1,000 RPD Flash tier · 128K ctx · No credit card' },
  { value: 'ollama', label: 'Ollama Cloud', url: 'https://ollama.com/settings/keys', cardName: 'Ollama Cloud', apiUrl: 'https://ollama.com/v1', description: 'Hosted open-weight frontier models on GPU-time free quotas via ollama.com.', rateMeta: '5h session cap · 1M ctx · No credit card' },
  { value: 'kilo', label: 'Kilo Gateway (no key needed)', url: 'https://app.kilo.ai', keyless: true, cardName: 'Kilo Code Gateway', apiUrl: 'https://api.kilo.ai/api/gateway/v1', description: 'Coding-optimized AI gateway supporting anonymous :free routes with no API key required.', rateMeta: '200 req/hr per IP (anonymous :free) · 1M ctx · No credit card' },
  { value: 'pollinations', label: 'Pollinations', url: 'https://enter.pollinations.ai', cardName: 'Pollinations', apiUrl: 'https://gen.pollinations.ai/v1', description: 'Unified Pollinations OpenAI-compatible gateway; validates against /account/key.', rateMeta: '1 pollen/hr recurring free capacity · 128K ctx · No credit card' },
  { value: 'ovh', label: 'OVH AI Endpoints (no key needed)', url: 'https://endpoints.ai.cloud.ovh.net', keyless: true, cardName: 'OVHcloud AI Endpoints', apiUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', description: 'EU-hosted GDPR-compliant free LLM endpoints with an anonymous zero-key tier and tool calling.', rateMeta: '2 RPM anonymous (no registration) · 262K ctx · No credit card' },
  { value: 'llm7', label: 'LLM7 (anon ok)', url: 'https://llm7.io', keyless: true, cardName: 'LLM7.io', apiUrl: 'https://api.llm7.io/v1', description: 'Community aggregator exposing Qwen, Llama, and Codestral routes with optional token upgrade.', rateMeta: '100 req/hr free (anon + token) · 1M ctx · No credit card' },
  { value: 'huggingface', label: 'HuggingFace Router', url: 'https://huggingface.co/settings/tokens', cardName: 'Hugging Face Router', apiUrl: 'https://router.huggingface.co/v1', description: 'Unified Hugging Face Inference Providers router with recurring monthly free credits.', rateMeta: '$0.10/mo free credits · 128K ctx · No credit card' },
  { value: 'hfspaces', label: 'Hugging Face Spaces (image and video · shared daily GPU time)', url: 'https://huggingface.co/settings/tokens', keyless: true, cardName: 'Hugging Face Spaces', description: 'ZeroGPU community image and video spaces working anonymously or with a personal HF token.', rateMeta: 'Keyless · Shared daily GPU time · No credit card' },
  { value: 'opencode', label: 'OpenCode Zen (paid models only)', url: 'https://opencode.ai/auth', cardName: 'OpenCode Zen', apiUrl: 'https://opencode.ai/zen/v1', description: 'OpenAI-compatible developer gateway serving Zen curated models.', rateMeta: 'Key required · Free & pay-as-you-go routes' },
  { value: 'agnes', label: 'Agnes AI (free key)', url: 'https://platform.agnes-ai.com', cardName: 'Agnes AI', apiUrl: 'https://apihub.agnes-ai.com/v1', description: 'First-party Agnes reasoning and image models at $0/token promotional pricing.', rateMeta: '~30 concurrent req · 512K ctx · No credit card' },
  { value: 'reka', label: 'Reka (prepaid credits)', url: 'https://platform.reka.ai', cardName: 'Reka', apiUrl: 'https://api.reka.ai/v1', description: 'Native multimodal text, image & video reasoning API.', rateMeta: 'Prepaid / existing credits' },
  { value: 'siliconflow', label: 'SiliconFlow (image + TTS)', url: 'https://siliconflow.com', cardName: 'SiliconFlow', apiUrl: 'https://api.siliconflow.com/v1', description: 'Hosted open-weight chat, FLUX image generation, and CosyVoice TTS models.', rateMeta: 'Free image & TTS + credits · No credit card' },
  { value: 'routeway', label: 'Routeway (free key)', url: 'https://routeway.ai', cardName: 'Routeway', apiUrl: 'https://api.routeway.ai/v1', description: 'OpenAI-compatible :free model aggregator with free developer keys.', rateMeta: '5–20 RPM · 200 RPD · No credit card' },
  { value: 'bazaarlink', label: 'BazaarLink (free key)', url: 'https://bazaarlink.ai', cardName: 'BazaarLink', apiUrl: 'https://bazaarlink.ai/api/v1', description: 'OpenAI-compatible aggregator featuring the zero-cost auto:free router.', rateMeta: '10 RPM · 60 units/day · No credit card' },
  { value: 'ainative', label: 'AINative Studio (paid credits)', url: 'https://ainative.studio', apiUrl: 'https://api.ainative.studio/api/v1', hidden: true, description: 'Legacy paid-credits aggregator kept for existing keys.', rateMeta: 'Paid plans only' },
  { value: 'aion', label: 'Aion Labs (free key)', url: 'https://www.aionlabs.ai', cardName: 'Aion Labs', apiUrl: 'https://api.aionlabs.ai/v1', description: 'First-party Aion 2.0 & 3.5 Mini inference API with daily free credits.', rateMeta: 'Daily free credits · 262K ctx · No credit card' },
  { value: 'requesty', label: 'Requesty (free key)', url: 'https://www.requesty.ai', cardName: 'Requesty', apiUrl: 'https://router.requesty.ai/v1', description: 'Unified LLM router with recurring 200 RPD free model quota.', rateMeta: '20 RPM · 200 RPD · No credit card' },
  { value: 'navy', label: 'NavyAI (free key)', url: 'https://api.navy', cardName: 'NavyAI', apiUrl: 'https://api.navy/v1', description: 'OpenAI-compatible unified gateway granting 150K tokens/day on the free plan.', rateMeta: '20 RPM · 150K tokens/day · No credit card' },
  { value: 'nara', label: 'NaraRouter (free key)', url: 'https://router.bynara.id', cardName: 'NaraRouter', apiUrl: 'https://router.bynara.id/v1', description: 'Aggregator offering daily resetting free routes with Telegram verification.', rateMeta: 'Daily reset · Telegram verification' },
  { value: 'sealion', label: 'SEA-LION (free key)', url: 'https://sea-lion.ai', cardName: 'SEA-LION (AI Singapore)', apiUrl: 'https://api.sea-lion.ai/v1', description: 'AI Singapore Southeast-Asian multilingual model API at 10 RPM free.', rateMeta: '10 RPM · No credit card' },
  { value: 'orcarouter', label: 'OrcaRouter (free key)', url: 'https://www.orcarouter.ai', cardName: 'OrcaRouter', apiUrl: 'https://api.orcarouter.ai/v1', description: 'Aggregator exposing recurring zero-cost *-free aliases and auto routing.', rateMeta: '10–50 RPM · 50–250 RPD · 1M ctx · No credit card' },
  { value: 'unorouter', label: 'UnoRouter (free key)', url: 'https://unorouter.com', cardName: 'UnoRouter', apiUrl: 'https://api.unorouter.com/v1', description: 'OpenAI-compatible :free router across hosted open weights.', rateMeta: 'Rate-limited :free tier · No credit card' },
  { value: 'xkiro', label: 'xKiro (free key)', url: 'https://xkiro.com', cardName: 'xKiro', apiUrl: 'https://api.xkiro.com/v1', description: 'OpenAI-compatible gateway offering 5M free tokens/day across Mistral & DeepSeek.', rateMeta: '5M tokens/day free · No credit card' },
  // AnyAPI advertises 100K tokens/day free, but live testing on 2026-08-10
  // could not get a single free-tier request served (see
  // CATALOG-ANYAPI-SMOKE-2026-08-10 in the ops repo). No quota claim until
  // their free tier demonstrably works.
  { value: 'anyapi', label: 'AnyAPI (free key)', url: 'https://anyapi.ai', cardName: 'AnyAPI', apiUrl: 'https://api.anyapi.ai/v1', description: 'OpenAI-compatible free-and-basic model gateway.', rateMeta: 'Free key · No credit card' },
  // Free: glm-4.7-flash $0/1M in+out (0 Credits) on Models UI, 2026-10-22.
  { value: 'powertokens', label: 'PowerTokens (free: glm-4.7-flash)', url: 'https://www.powertokens.ai', cardName: 'PowerTokens', apiUrl: 'https://api.powertokens.ai/v1', description: 'OpenAI-compatible gateway featuring $0 glm-4.7-flash.', rateMeta: '0 credits ($0/M) · No credit card' },
  // Free during the beta with no rate limit, then 5K in + 1K out tokens/hour, 2026-11-10.
  { value: 'puter', label: 'Puter (use a dedicated free account token)', url: 'https://puter.com/dashboard', cardName: 'Puter', description: 'User-pays cloud AI gateway via a dedicated Puter auth token.', rateMeta: 'Rolling free token quota · No credit card' },
  { value: 'cheapllm', label: 'cheapllm.shop (free: DeepSeek V4.1 Flash)', url: 'https://cheapllm.shop/signup', cardName: 'cheapllm.shop', apiUrl: 'https://cheapllm.shop/v1', description: 'OpenAI-compatible host for DeepSeek V4.1 Flash with rolling hourly free tokens.', rateMeta: 'Rolling hourly free quota · No credit card' },
  // Free plan, no card: `auto` and `hrllm`, 20 requests/minute, 2026-11-23.
  { value: 'llmkiwi', label: 'LLM.kiwi (free: auto router)', url: 'https://llm.kiwi/dashboard', cardName: 'LLM.kiwi', apiUrl: 'https://api.llm.kiwi/v1', description: 'OpenAI-compatible router exposing permanent free auto and hrllm models.', rateMeta: '20 RPM · Free plan · No credit card' },
  // Free models in a mixed free/paid relay; some need a linked Discord, 2026-11-23.
  { value: 'tokenreply', label: 'TokenReply (free models)', url: 'https://www.tokenreply.com/console/token', cardName: 'TokenReply', apiUrl: 'https://api.tokenreply.com/v1', description: 'OpenAI-compatible relay hosting free reasoning and general chat models.', rateMeta: 'Free relay routes · No credit card' },
  { value: 'modelscope', label: 'ModelScope (free key, needs Aliyun cn binding)', url: 'https://modelscope.cn/my/myaccesstoken', cardName: 'ModelScope', apiUrl: 'https://api-inference.modelscope.cn/v1', description: 'Alibaba ModelScope open-model inference (~250 Magicubes/day).', rateMeta: '~125 req/day · Requires Aliyun CN binding' },
  { value: 'aihorde', label: 'AI Horde (no key needed, slow)', url: 'https://aihorde.net/register', keyless: true, cardName: 'AI Horde', apiUrl: 'https://oai.aihorde.net/v1', description: 'Community-powered distributed inference queue; works anonymously or with a free aihorde.net key.', rateMeta: 'Keyless Volunteer Cluster (0000000000) · 32K ctx · No credit card' },
  // Chinese domestic providers.
  { value: 'qianfan', label: 'Baidu Qianfan (free ERNIE, needs cn real-name)', url: 'https://console.bce.baidu.com/qianfan/overview', cardName: 'Baidu Qianfan', apiUrl: 'https://qianfan.baidubce.com/v2', description: 'Baidu ERNIE-Speed, ERNIE-Lite, and ERNIE-Tiny forever-free endpoints.', rateMeta: 'Unlimited free ERNIE-Speed/Lite · CN real-name' },
  { value: 'volcengine', label: 'Volcengine Ark (free daily, needs cn real-name)', url: 'https://console.volcengine.com/ark', cardName: 'Volcengine Ark (Doubao)', apiUrl: 'https://ark.cn-beijing.volces.com/api/v3', description: 'ByteDance Doubao models with 2M tokens/day/model recurring developer quota.', rateMeta: '500 RPM · 2M TPD/model · CN real-name' },
  { value: 'longcat', label: 'LongCat (free daily, email signup ok)', url: 'https://longcat.chat/platform', cardName: 'LongCat', apiUrl: 'https://api.longcat.chat/openai/v1', description: 'Meituan LongCat daily free inference API accepting international email signup.', rateMeta: '100K+ tokens/day · Email signup · No credit card' },
  { value: 'xfyun', label: 'iFlytek Spark (free Lite, needs cn real-name)', url: 'https://console.xfyun.cn', cardName: 'iFlytek Spark', apiUrl: 'https://spark-api-open.xf-yun.com/v1', description: 'iFlytek Spark Lite permanently free OpenAI-compatible HTTP endpoint.', rateMeta: 'Free Spark Lite · CN real-name' },

  // Newly added Free Cloud, Aggregator & Specialist Providers
  { value: 'sambanova', label: 'SambaNova Cloud', url: 'https://cloud.sambanova.ai/apis', cardName: 'SambaNova Cloud', apiUrl: 'https://api.sambanova.ai/v1', description: 'Fast RDU hardware inference hosting Llama, Qwen, and DeepSeek models.', rateMeta: '10–30 RPM · Trial/free developer access · 128K ctx · No credit card' },
  { value: 'deepseek', label: 'DeepSeek', url: 'https://platform.deepseek.com/api_keys', cardName: 'DeepSeek', apiUrl: 'https://api.deepseek.com/v1', description: 'First-party DeepSeek-V3 and DeepSeek-R1 reasoning OpenAI-compatible endpoint.', rateMeta: 'Starter grant + pay-as-you-go · 128K ctx' },
  { value: 'xai', label: 'xAI (Grok)', url: 'https://console.x.ai/', cardName: 'xAI (Grok)', apiUrl: 'https://api.x.ai/v1', description: 'First-party Grok API with OpenAI-compatible chat and vision endpoints.', rateMeta: 'Free trial/data-sharing credits · 131K ctx' },
  { value: 'fireworks', label: 'Fireworks AI', url: 'https://fireworks.ai/account/api-keys', cardName: 'Fireworks AI', apiUrl: 'https://api.fireworks.ai/inference/v1', description: 'High-throughput serverless inference for Llama, DeepSeek, Qwen, and Mixtral.', rateMeta: '10 RPM free / Starter credits · 1M ctx · No credit card' },
  { value: 'nebius', label: 'Nebius AI Studio', url: 'https://studio.nebius.com/settings/api-keys', cardName: 'Nebius AI Studio', apiUrl: 'https://api.studio.nebius.com/v1', description: 'European cloud inference studio with starter credits for open-weight models.', rateMeta: 'Free starter credits · 131K ctx · No credit card' },
  { value: 'novita', label: 'Novita AI', url: 'https://novita.ai/settings/key-management', cardName: 'Novita AI', apiUrl: 'https://api.novita.ai/v3/openai', description: 'Serverless OpenAI-compatible inference platform with free trial credits.', rateMeta: '60 RPM · Free trial credits · 1M ctx' },
  { value: 'hyperbolic', label: 'Hyperbolic', url: 'https://app.hyperbolic.xyz/settings', cardName: 'Hyperbolic', apiUrl: 'https://api.hyperbolic.ai/inference/v1', description: 'Decentralized GPU inference hosting Llama, DeepSeek, and Qwen with starter credit.', rateMeta: '300 RPM · Starter credit · Phone verification' },
  { value: 'alibaba', label: 'Qwen (Alibaba Model Studio)', url: 'https://bailian.console.alibabacloud.com/', cardName: 'Qwen (Alibaba Cloud)', apiUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', description: 'International Alibaba DashScope OpenAI-compatible endpoint for Qwen models.', rateMeta: '60 RPM · 1M free tokens/model · 1M ctx' },
  { value: 'vercel', label: 'Vercel AI Gateway', url: 'https://vercel.com/ai-gateway', cardName: 'Vercel AI Gateway', apiUrl: 'https://ai-gateway.vercel.sh/v1', description: 'Unified Vercel AI Gateway offering $5 recurring monthly credits on eligible models.', rateMeta: '$5/mo free credits · 128K ctx · No credit card' },
  { value: 'chutes', label: 'Chutes.ai', url: 'https://chutes.ai/app', cardName: 'Chutes.ai', apiUrl: 'https://llm.chutes.ai/v1', description: 'Open-weight serverless inference cluster on Bittensor compute.', rateMeta: 'Pay-per-request / starter access · 128K ctx' },
  { value: 'glhf', label: 'glhf.chat', url: 'https://glhf.chat/users/settings/api', cardName: 'glhf.chat', apiUrl: 'https://glhf.chat/api/openai/v1', description: 'Run any open-source Hugging Face model behind one OpenAI-compatible key.', rateMeta: 'Up to 480 req/8h · No credit card' },
  { value: 'ai21', label: 'AI21 Labs', url: 'https://studio.ai21.com/account/api-key', cardName: 'AI21 Labs', apiUrl: 'https://api.ai21.com/studio/v1', description: 'Jamba hybrid SSM-Transformer models with free Studio starter credits.', rateMeta: 'Free Studio credits · 256K ctx · No credit card' },
  { value: 'nscale', label: 'Nscale', url: 'https://console.nscale.com', cardName: 'Nscale', apiUrl: 'https://inference.api.nscale.com/v1', description: 'European hyperscale serverless inference for Qwen, Llama, and DeepSeek.', rateMeta: 'Free trial credits · 128K ctx' },
  { value: 'aihubmix', label: 'AIHubMix', url: 'https://aihubmix.com', cardName: 'AIHubMix', apiUrl: 'https://aihubmix.com/v1', description: 'Unified model proxy serving coding-glm, coding-kimi, Gemma 4 & Nemotron :free routes.', rateMeta: '5 RPM · 100–500 RPD · 1M tokens/day · 1M ctx · No credit card' },
  { value: 'inception', label: 'Inception Labs (Mercury)', url: 'https://platform.inceptionlabs.ai', cardName: 'Inception Labs', apiUrl: 'https://api.inceptionlabs.ai/v1', description: 'Ultra-fast diffusion LLM (Mercury Coder) with 100M free starter tokens.', rateMeta: '1,000 RPM · 100M token grant · 1M ctx · No credit card' },
  { value: 'scaleway', label: 'Scaleway Generative APIs', url: 'https://console.scaleway.com/generative-api/models', cardName: 'Scaleway Generative APIs', apiUrl: 'https://api.scaleway.ai/v1', description: 'GDPR-compliant European serverless LLM inference by Scaleway.', rateMeta: 'Free tier / starter credits · 128K ctx' },
  { value: 'upstage', label: 'Upstage (Solar)', url: 'https://console.upstage.ai/', cardName: 'Upstage Solar', apiUrl: 'https://api.upstage.ai/v1/solar', description: 'Solar Pro & Mini first-party reasoning and document models with free credits.', rateMeta: 'Free starter credits · 128K ctx · No credit card' },
  { value: 'baseten', label: 'Baseten', url: 'https://app.baseten.co/settings/api_keys', cardName: 'Baseten', apiUrl: 'https://inference.baseten.co/v1', description: 'High-speed Model APIs with starter credits across open frontier models.', rateMeta: 'Starter credits · 128K ctx' },
  { value: 'bytez', label: 'Bytez', url: 'https://bytez.com/api', cardName: 'Bytez', apiUrl: 'https://api.bytez.com/models/v2/openai/v1', description: 'Developer inference platform granting $1 every 4 weeks across open models.', rateMeta: '10 RPS · $1/4 weeks recurring · No credit card' },
  { value: 'friendli', label: 'Friendli AI', url: 'https://suite.friendli.ai/', cardName: 'Friendli AI', apiUrl: 'https://inference.friendli.ai/v1', description: 'Low-latency serverless inference for open models on Tier 0 free credits.', rateMeta: 'Adaptive RPM · Free credits · 1M ctx' },
  { value: 'regolo', label: 'Regolo.ai', url: 'https://regolo.ai', cardName: 'Regolo.ai', apiUrl: 'https://api.regolo.ai/v1', description: 'European zero-data-retention AI cloud with 1M tokens/day free trial.', rateMeta: '1M tokens/day (30-day trial) · 128K ctx' },
  { value: 'inpherio', label: 'Inpherio', url: 'https://inpherio.co.uk', cardName: 'Inpherio', apiUrl: 'https://inpherio.co.uk/v1', description: 'OpenAI-compatible chat & embeddings offering up to 100 free calls/day.', rateMeta: '50 calls/hr per model · 100 RPD · 262K ctx · No credit card' },
  { value: 'hanzo', label: 'Hanzo AI', url: 'https://hanzo.ai', cardName: 'Hanzo AI', apiUrl: 'https://api.hanzo.ai/v1', description: 'OpenAI-compatible inference gateway providing 50 free requests/day.', rateMeta: '50 RPD · 1M ctx · No credit card' },
  { value: 'kado', label: 'Kado', url: 'https://kado.so', cardName: 'Kado', apiUrl: 'https://api.kado.so/v1', description: 'High-speed router offering up to 1,000 free requests per day.', rateMeta: '60 RPM · 1,000 RPD · No credit card' },
  { value: 'tokenharbor', label: 'Token Harbor', url: 'https://tokenharbor.ai', cardName: 'Token Harbor', apiUrl: 'https://tokenharbor.ai/v1', description: 'Gateway offering rolling 7-day free allowances at 60 RPM.', rateMeta: '60 RPM · 1,800 req/hr · Rolling 7d free · No credit card' },
  { value: 'bf16', label: 'BF16', url: 'https://bf16.ai', cardName: 'BF16', apiUrl: 'https://api.bf16.ai/v1', description: 'Low-latency open-model gateway supporting 180 RPM free tier.', rateMeta: '180 RPM · 1M ctx · No credit card' },
  { value: 'dahl', label: 'Dahl Inference', url: 'https://dahl.global', cardName: 'Dahl Inference', apiUrl: 'https://inference.dahl.global/v1', description: 'Promotional inference endpoint granting 100M free tokens.', rateMeta: '100M token grant · No credit card' },
  { value: 'vlmrun', label: 'VLM Run Gateway', url: 'https://docs.vlm.run/gateway/rate-limits', cardName: 'VLM Run Gateway', apiUrl: 'https://gateway.vlm.run/v1/openai', description: 'Vision-language OpenAI gateway with free IP and authenticated request tiers.', rateMeta: '10–240 RPM · 100 RPD free · Vision · No credit card' },
  { value: 'uncensoredlabs', label: 'UncensoredLabs', url: 'https://uncensoredlabs.dev', cardName: 'UncensoredLabs', apiUrl: 'https://uncensoredlabs.dev/v1', description: 'Community open-weights inference gateway.', rateMeta: 'Free rate-limited tier · No credit card' },
  { value: 'runcrate', label: 'Runcrate', url: 'https://www.runcrate.ai/inference/free', cardName: 'Runcrate', apiUrl: 'https://api.runcrate.ai/v1', description: 'Free serverless inference gateway for curated open models.', rateMeta: 'Free inference tier · No credit card' },
  { value: 'moark', label: 'Moark (Gitee AI)', url: 'https://moark.com', cardName: 'Moark (Gitee AI)', apiUrl: 'https://api.moark.com/v1', description: 'Hosted open-weight models granting 100 free calls/day.', rateMeta: '100 free calls/day · Phone verification' },
  { value: 'mixlayer', label: 'Mixlayer', url: 'https://docs.mixlayer.com/credits-and-limits', cardName: 'Mixlayer', apiUrl: 'https://models.mixlayer.ai/v1', description: 'Compute inference platform with free-tier quotas per organization.', rateMeta: 'Free tier quotas · 131K ctx' },
  { value: 'nlpcloud', label: 'NLP Cloud', url: 'https://nlpcloud.com/', cardName: 'NLP Cloud', apiUrl: 'https://api.nlpcloud.io/v1', description: 'Production NLP & LLM inference API offering limited free requests.', rateMeta: '2 concurrent req · 128K ctx · No credit card' },
  { value: 'nous', label: 'Nous Portal', url: 'https://portal.nousresearch.com', cardName: 'Nous Portal', apiUrl: 'https://inference-api.nousresearch.com/v1', description: 'First-party Hermes reasoning endpoints by Nous Research.', rateMeta: 'Free model routes · 1M ctx' },
  { value: 'sarvam', label: 'Sarvam AI', url: 'https://dashboard.sarvam.ai/', cardName: 'Sarvam AI', apiUrl: 'https://api.sarvam.ai/v1', description: 'Multilingual Indian & English sovereign AI chat and speech API.', rateMeta: 'Starter credits · Phone verification' },
  { value: 'aethercomputee', label: 'AetherComputee', url: 'https://aethercomputee.com', cardName: 'AetherComputee', apiUrl: 'https://api.aethercomputee.com/v1', description: 'OpenAI-compatible distributed inference endpoint.', rateMeta: 'Free tier access' },
  { value: 'amdtoklab', label: 'AMD Token Lab', url: 'https://tokenlab.amd.com', cardName: 'AMD Token Lab', apiUrl: 'https://api.tokenlab.amd.com/v1', description: 'AMD Instinct cloud evaluation endpoint for open models.', rateMeta: 'Evaluation quota' },
  { value: 'axforge', label: 'AxForge', url: 'https://axforge.ai', cardName: 'AxForge', apiUrl: 'https://api.axforge.ai/v1', description: 'OpenAI-compatible gateway with free model inference.', rateMeta: 'Free tier quota' },
  { value: 'baichuan', label: 'Baichuan AI', url: 'https://platform.baichuan-ai.com/', cardName: 'Baichuan AI', apiUrl: 'https://api.baichuan-ai.com/v1', description: 'Baichuan first-party chat and web-search models.', rateMeta: 'Starter grant' },
  { value: 'cerebrium', label: 'Cerebrium', url: 'https://dashboard.cerebrium.ai/', cardName: 'Cerebrium', apiUrl: 'https://api.cortex.cerebrium.ai/v4', description: 'Serverless GPU inference endpoints with free starter credits.', rateMeta: 'Starter credits' },
  { value: 'hpcai', label: 'HPC-AI Model APIs', url: 'https://api.hpc-ai.com/', cardName: 'HPC-AI', apiUrl: 'https://api.hpc-ai.com/inference/v1', description: 'Open-weight inference service with starter grant.', rateMeta: 'Starter credits' },
  { value: 'sensenova', label: 'SenseNova', url: 'https://console.sensecore.cn/', cardName: 'SenseNova (SenseTime)', apiUrl: 'https://token.sensenova.cn/v1', description: 'SenseTime SenseNova OpenAI-compatible endpoint.', rateMeta: 'Free beta / starter quota · Phone verification' },
  { value: 'tokenhub', label: 'Tencent Cloud TokenHub', url: 'https://www.tencentcloud.com/act/pro/tokenhub', cardName: 'Tencent TokenHub', apiUrl: 'https://tokenhub-intl.tencentcloudmaas.com/v1', description: 'Tencent Cloud international TokenHub LLM marketplace.', rateMeta: 'Free starter credits' },
  { value: 'vertex', label: 'Google Vertex AI Express', url: 'https://cloud.google.com/vertex-ai', cardName: 'Google Vertex AI Express', apiUrl: 'https://aiplatform.googleapis.com/v1/publishers/google/models', description: 'Vertex AI Express mode API key access for Gemini 2.5/3 Flash & Pro.', rateMeta: '10 RPM Express free quota · 1M ctx' },
  { value: 'watsonx', label: 'IBM watsonx.ai (Lite)', url: 'https://dataplatform.cloud.ibm.com/', cardName: 'IBM watsonx.ai', apiUrl: 'https://us-south.ml.cloud.ibm.com/ml/v1/text/chat', description: 'IBM Granite & Meta Llama endpoints on Lite plan (use apikey:project_id).', rateMeta: '2 RPS · 300K tokens/mo Lite' },
  { value: 'replicate', label: 'Replicate', url: 'https://replicate.com/account/api-tokens', cardName: 'Replicate', apiUrl: 'https://api.replicate.com/v1', description: 'Run Llama, DeepSeek, and media models via Replicate API tokens.', rateMeta: 'Starter credits' },
  { value: 'jina', label: 'Jina AI (Embeddings)', url: 'https://jina.ai/embeddings/', cardName: 'Jina AI', apiUrl: 'https://api.jina.ai/v1', description: 'Multilingual & multimodal embedding and reranker API with free key tier.', rateMeta: '100 RPM · 100K TPM embeddings · No credit card' },
  { value: 'voyage', label: 'Voyage AI (Embeddings)', url: 'https://dash.voyageai.com/api-keys', cardName: 'Voyage AI', apiUrl: 'https://api.voyageai.com/v1', description: 'High-accuracy code, finance & general embeddings with free starter tokens.', rateMeta: 'Free token grant · Embeddings API' },
  { value: 'grexlabs', label: 'GrexLabs (no key needed)', url: 'https://www.grexlabs.in', keyless: true, cardName: 'GrexLabs', apiUrl: 'https://www.grexlabs.in/api/v1', description: 'Keyless :free gateway serving DeepSeek V4, Nemotron Ultra, Gemma 4, and Kimi K4.', rateMeta: 'Keyless · :free tier · No credit card' },
  { value: 'vaaya', label: 'Vaaya (free key)', url: 'https://vaaya.ai', cardName: 'Vaaya', apiUrl: 'https://vaaya.ai/api/llm/v1', description: 'Free developer gateway exposing GPT-OSS 120B, DeepSeek V4 Flash, and Gemma 4.', rateMeta: 'Daily free tier · No credit card' },
  { value: 'architect', label: 'Architect Inference (free key)', url: 'https://inference.ai.exchange', cardName: 'Architect Inference', apiUrl: 'https://router.inference.ai.exchange/v1', description: 'Free inference router hosting DeepSeek V4.1 Flash, Qwen 3.8, and GLM 5.3 Flash.', rateMeta: 'Daily free tier · No credit card' },
]

/** Providers a new user can pick (`hidden` ones only stay for existing keys). */
export const LISTED_PLATFORMS = PLATFORMS.filter(p => !p.hidden)

export interface ProviderCardMeta {
  platform: Platform
  cardName: string
  pickerLabel: string
  url: string
  apiUrl: string | null
  description: string
  rateMeta: string
  keyless: boolean
  hidden: boolean
  isSearch: boolean
}

export function getProviderCardMeta(
  platform: string,
  serverEntry?: Partial<ProviderChecklistEntry>,
): ProviderCardMeta {
  const searchEntry = SEARCH_PROVIDERS.find(p => p.value === platform)
  if (searchEntry) {
    const cleanName = searchEntry.label.replace(/\s*\(.*\)$/, '')
    const paren = searchEntry.label.match(/\((.*)\)$/)?.[1]
    return {
      platform: searchEntry.value,
      cardName: cleanName,
      pickerLabel: searchEntry.label,
      url: searchEntry.url,
      apiUrl: serverEntry?.apiUrl ?? null,
      description: 'Web search engine API serving /v1/search and agent web_search tools.',
      rateMeta: paren ? `${paren} · Web search` : 'Web search API',
      keyless: Boolean(searchEntry.keyless ?? serverEntry?.keyless),
      hidden: false,
      isSearch: true,
    }
  }

  const entry = PLATFORMS.find(p => p.value === platform)
  if (entry) {
    const paren = entry.label.match(/\((.*)\)$/)?.[1]
    const cleanName = entry.cardName ?? entry.label.replace(/\s*\(.*\)$/, '')
    return {
      platform: entry.value,
      cardName: cleanName,
      pickerLabel: entry.label,
      url: entry.url,
      apiUrl: serverEntry?.apiUrl ?? entry.apiUrl ?? null,
      description: entry.description ?? `OpenAI-compatible & native free inference endpoints for ${cleanName}.`,
      rateMeta: entry.rateMeta ?? (paren ? `${paren} · Free tier` : 'Free API tier'),
      keyless: Boolean(serverEntry?.keyless ?? entry.keyless),
      hidden: Boolean(entry.hidden),
      isSearch: false,
    }
  }

  const name = serverEntry?.name ?? platform
  return {
    platform: platform as Platform,
    cardName: name,
    pickerLabel: name,
    url: '',
    apiUrl: serverEntry?.apiUrl ?? null,
    description: `Free inference gateway for ${name}.`,
    rateMeta: 'Free API tier',
    keyless: Boolean(serverEntry?.keyless),
    hidden: false,
    isSearch: serverEntry?.kind === 'search',
  }
}

// 'custom' is configured through its own form (base URL + model), not the
// generic key dropdown — but it still appears in the grouped provider list.
export const CUSTOM_GROUP: { value: Platform; label: string; url: string } = {
  value: 'custom',
  label: 'Custom (OpenAI-compatible)',
  url: '',
}

export const CUSTOM_MODEL_KIND_LABEL: Record<ApiKeyModel['kind'], string> = {
  chat: 'keys.customTypeChat',
  embedding: 'keys.customTypeEmbedding',
  image: 'keys.customTypeImage',
  audio: 'keys.customTypeAudio',
  transcription: 'keys.customTypeTranscription',
  search: 'keys.customTypeSearch',
  decision: 'keys.customTypeDecision',
}

export function customModelDeleteKey(model: ApiKeyModel): string {
  return `${model.kind}:${model.id}`
}

export function customModelDeletePath(model: ApiKeyModel): string {
  if (model.kind === 'chat') return `/api/models/custom/${model.id}`
  if (model.kind === 'embedding') return `/api/embeddings/custom/${model.id}`
  return `/api/media/custom/${model.id}`
}

export const statusDot: Record<string, string> = {
  healthy: 'bg-emerald-500',
  rate_limited: 'bg-amber-500',
  invalid: 'bg-rose-500',
  error: 'bg-rose-500',
  unknown: 'bg-muted-foreground/40',
}

export const statusLabelKey: Record<string, string> = {
  healthy: 'status.healthy',
  rate_limited: 'status.rateLimited',
  invalid: 'status.invalid',
  error: 'status.error',
  unknown: 'status.unchecked',
}

export interface HealthPlatform {
  platform: string
  totalKeys: number
  healthyKeys: number
  rateLimitedKeys: number
  invalidKeys: number
  errorKeys: number
  unknownKeys: number
}

export interface HealthData {
  platforms: HealthPlatform[]
  keys: { id: number; platform: string; status: string; lastCheckedAt: string | null; lastHealthyAt?: string | null; lastHealthError: string | null }[]
  quotaStates: ProviderQuotaState[]
}
