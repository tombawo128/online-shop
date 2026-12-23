export const config = {
  storeName: 'Urban Thread',
  currency: '$',
  whatsapp: (import.meta.env.VITE_SELLER_WHATSAPP || '').replace(/\D/g, '')
};

export const money = (n) => config.currency + Number(n).toFixed(2);
