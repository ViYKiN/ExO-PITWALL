export const feedbackCategories = Object.freeze([
  'Bug Report',
  'Feature Request',
  'Setup Conversion Error',
  'General Feedback',
  'Other',
])

export function validateFeedback(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const {category, name, message} = value
  if (!feedbackCategories.includes(category) || typeof name !== 'string' || typeof message !== 'string') return null
  const cleanName = name.trim()
  const cleanMessage = message.trim()
  if (cleanName.length > 80 || cleanMessage.length < 10 || cleanMessage.length > 1500) return null
  if (/[\x00-\x1f\x7f]/.test(cleanName) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(cleanMessage)) return null
  return {category, name:cleanName, message:cleanMessage}
}

export function feedbackDestination(category) {
  return category === 'Bug Report' || category === 'Setup Conversion Error' ? 'bugs' : 'feedback'
}

export function neutralizeMentions(value) {
  return value.replace(/@/g, '@\u200b')
}

export function discordFeedbackMessage(submission) {
  const destination = feedbackDestination(submission.category)
  return {
    allowed_mentions:{parse:[]},
    embeds:[{
      title:destination === 'bugs' ? 'Bug report' : 'Website feedback',
      color:0x00d4ff,
      description:neutralizeMentions(submission.message),
      fields:[
        {name:'Category',value:submission.category,inline:true},
        {name:'Username',value:neutralizeMentions(submission.name)||'Not provided',inline:true},
      ],
    }],
  }
}
