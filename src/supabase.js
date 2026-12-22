import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { demoClient } from './demo-db.js';

// Deneme sürümü: veri yalnız tarayıcıda durur, panel şifresiz açılır, Supabase'e hiç bağlanılmaz.
// Şifresiz panel gerçek veritabanına bağlanmamalı: müşteri adları ve telefonları herkese açılır.
export const DEMO = import.meta.env.VITE_DEMO !== '0'; // gerçek kip yalnız açıkça 0 verilince;
export const sb = DEMO ? demoClient : createClient(SUPABASE_URL, SUPABASE_KEY);
