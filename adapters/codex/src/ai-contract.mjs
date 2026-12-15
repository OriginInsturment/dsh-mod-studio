// Both hosts must still be able to read the original model cache signatures.
export class AiRunnerError extends Error {}
export const model=process.env.STUDIO_AI_MODEL||'gpt-6.3-astra'
export const validModel=/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(model)
export const modelVersion=({model,effort})=>'openai:'+model+':'+effort+':structured-v2'
export const AI_MODEL_VERSION=validModel?modelVersion({model,effort:'low'}):'invalid'
export async function unavailableRunner(){
  throw new AiRunnerError('请在新版创作台中打开桌面新聊天。')
}
