import api from './api';

export const getAIHealth = async () => {
  const response = await api.get('/ai/health', { timeout: 8000 });
  return response.data?.data || { configured: false, available: false };
};

export const sendAIChat = async ({
  message,
  history = [],
  includeContext = true,
}) => {
  const sanitizedHistory = history
    .filter(
      (item) =>
        item &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string' &&
        item.content.trim().length > 0,
    )
    .slice(-20)
    .map((item) => ({
      role: item.role,
      content: item.content.slice(0, 8000),
    }));

  const response = await api.post(
    '/ai/chat',
    {
      message: message.trim(),
      history: sanitizedHistory,
      includeContext,
    },
    { timeout: 45000 },
  );

  return response.data?.data || {
    reply: '',
    sources: [],
    model: null,
    contextIncluded: includeContext,
  };
};
