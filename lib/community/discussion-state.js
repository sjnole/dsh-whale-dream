export function commentThreads(comments) {
  const byId=new Map(comments.map(row=>[row.id,row]));
  const groups=new Map();
  // Flatten by root, keeping every reply's own direct parent intact.
  for(const row of comments){
    let root=row;
    const seen=new Set([row.id]);
    while(root.parentId && byId.has(root.parentId) && !seen.has(root.parentId)){
      root=byId.get(root.parentId);seen.add(root.id);
    }
    if(!groups.has(root.id))groups.set(root.id,{root,replies:[]});
    if(root!==row)groups.get(root.id).replies.push(row);
  }
  return [...groups.values()];
}
export function topThree(list) {
  return list.filter(c=>!c.deletedAt).slice().sort((a,b)=>b.likeCount-a.likeCount||a.createdAt-b.createdAt||a.id.localeCompare(b.id)).slice(0,3);
}
export function applyCommentLike(post,comment) {
  const update=c=>c.id!==comment.id || c.liked!==comment.liked ? c :
    {...c,liked:!c.liked,likeCount:Math.max(0,c.likeCount+(c.liked?-1:1))};
  return {...post,comments:post.comments.map(update),topComments:topThree(post.topComments.map(update))};
}
