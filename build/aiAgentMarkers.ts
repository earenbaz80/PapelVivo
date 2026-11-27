/**
 * Agentes y proveedores de IA que no deben aparecer en la build de tienda.
 *
 * Se buscan con límites de palabra y sin distinguir mayúsculas. Sólo se
 * incluyen marcas que no son léxico común, o variantes con dominio/contexto de
 * marca. Palabras como `aider` (verbo francés), `lovable`, `devin`, `gemini`,
 * `mistral`, `claude`, `copilot`, `windsurf`, `codex`, `perplexity`, `cohere`,
 * `grok` o `anthropic` quedan fuera sueltas para no rechazar textos legítimos.
 *
 * `Cursor`, `xAI` y `Hugging Face` se buscan aparte, con capitalización de
 * marca: `cursor` en minúscula es una propiedad CSS legítima y la fuente
 * `TeX Gyre Cursor` de PDF.js no debe hacer fallar la build.
 */
export const AI_AGENT_MARKERS = [
  'freebuff',
  'codebuff',
  'openai',
  'chatgpt',
  'codeium',
  'anysphere',
  'replit',
  'tabnine',
  'sourcegraph',
  'deepseek',
  'qwen',
  'ollama',
  'midjourney',
  'stability ai',
  'google ai',
  'azure openai',
  'aws bedrock',
  'amazon q',
  'bolt.new',
  'v0.dev',
  'cursor ai',
  'cursor.com',
  'cursor.sh',

  // Marcas ambiguas: sólo con dominio o contexto inequívoco.
  'gemini.google.com',
  'google gemini',
  'gemini ai',
  'lovable.dev',
  'lovable ai',
  'devin.ai',
  'devin ai',
  'mistral.ai',
  'mistral ai',
  'aider.chat',
  'aider ai',
  'claude.ai',
  'claude ai',
  'anthropic.com',
  'anthropic ai',
  'github copilot',
  'microsoft copilot',
  'copilot.microsoft.com',
  'windsurf.com',
  'windsurf ai',
  'codeium windsurf',
  'openai codex',
  'perplexity.ai',
  'perplexity ai',
  'cohere.com',
  'cohere ai',
  'grok.com',
  'grok ai',
  'x.ai',
  'huggingface.co',
  'huggingface',
] as const;

/** Nombres con capitalización de marca que también son palabras o nombres comunes. */
export const AI_AGENT_EXACT_MARKERS = ['Cursor', 'xAI', 'Hugging Face'] as const;
