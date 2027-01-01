// Create recipes table
CREATE TABLE recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  category TEXT,
  ingredients JSONB,
  steps JSONB,
  calories INTEGER,
  estimated_cost NUMERIC,
  image_url TEXT,
  avg_rating NUMERIC DEFAULT 0,
  review_count INTEGER DEFAULT 0,
  is_hidden BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

// Create reviews table
CREATE TABLE reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipe_id UUID REFERENCES recipes(id) ON DELETE CASCADE,
  rating INTEGER CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  image_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

// Create recipe-images bucket in Supabase Storage
-- This must be done via Supabase Dashboard or CLI:
-- 1. Go to https://app.supabase.io/
-- 2. Navigate to Storage > Buckets
-- 3. Create new bucket named "recipe-images" with public access