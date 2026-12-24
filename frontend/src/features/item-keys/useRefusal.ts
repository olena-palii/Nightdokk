import { useState } from 'react';

export function useRefusal() {
  const [refusal, setRefusal] = useState<string | null>(null);
  const attempt = (result: string | null) => {
    setRefusal(result);
    return result === null;
  };
  const clear = () => setRefusal(null);
  return { refusal, attempt, clear };
}
