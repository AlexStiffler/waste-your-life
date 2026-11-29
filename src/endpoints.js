const api = import.meta.env.VITE_CERTIFICATE_API || `${import.meta.env.BASE_URL}api/`;

export const certificateEndpoint = `${api}certificates`;
export const leaderboardEndpoint = `${api}leaderboard`;
