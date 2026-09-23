/** Probe TikTok public Creative Center (no RapidAPI). */
const urls = [
  'https://ads.tiktok.com/creative_radar_api/v1/popular_trend/hashtag/list?period=7&page=1&limit=20&country_code=US&sort_by=popular',
  'https://ads.tiktok.com/creative_radar_api/v1/popular_trend/hashtag/list?period=30&page=1&limit=10&country_code=US&sort_by=popular',
  'https://ads.tiktok.com/creative_radar_api/v1/popular_trend/list?period=7&page=1&limit=10&country_code=US&type=hashtag',
  'https://ads.tiktok.com/creative_radar_api/v1/popular_trend/video/list?period=7&page=1&limit=10&country_code=US',
  'https://ads.tiktok.com/creative_radar_api/v1/popular_trend/creator/list?period=7&page=1&limit=10&country_code=US',
  'https://ads.tiktok.com/creative_radar_api/v1/popular_trend/song/list?period=7&page=1&limit=10&country_code=US',
  'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en?period=7&region=US',
  'https://ads.tiktok.com/business/creativecenter/pc/en',
]

const headers = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  Referer: 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en',
  Origin: 'https://ads.tiktok.com',
}

for (const url of urls) {
  try {
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(15000),
    })
    const text = await res.text()
    console.log('\n', res.status, url.slice(0, 110))
    console.log(text.slice(0, 350).replace(/\s+/g, ' '))
  } catch (e) {
    console.log('ERR', url, e instanceof Error ? e.message : e)
  }
}
