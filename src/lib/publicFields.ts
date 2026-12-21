// Explicit public projection; personal identifiers and internal notes stay server-side.
export const PUBLIC_PARTICIPANT_FIELDS = 'id,team_id,name,position,number,photo_url,created_at,age,matches_played,goals_scored,yellow_cards,red_cards' as const;
export const PUBLIC_HISTORY_FIELDS = 'id,player_id,team_id,category,start_date,end_date,season,matches_played,goals_scored,yellow_cards,red_cards,created_at' as const;
