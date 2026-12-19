// An externally bound research service exposes only the authenticated private API.
// Local research routes, capture, provider credentials and journals are not a public gateway.
export function hostedBoundary(host,pathname){
 if(['127.0.0.1','localhost','::1'].includes(host))return 'local';
 if(pathname==='/api/health')return 'health';
 if(pathname.startsWith('/api/private-research/'))return 'private';
 return 'deny';
}
