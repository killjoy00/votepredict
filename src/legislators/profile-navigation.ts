/** Presentation-only navigation, with explicit route destinations. */
export function legislatorProfileLinks(id:string){
  const path='/dashboard/legislators/'+encodeURIComponent(id);
  return [
    {key:'votes',title:'Voting history',description:'Votes by term, party alignment and original sources.',href:path+'/votes'},
    {key:'committee',title:'Committee voting',description:'Senate committee votes and additional source records.',href:path+'/committee-votes'},
    {key:'activity',title:'Legislative activity',description:'Bill authorship, committee roles and leadership.',href:path+'/activity'},
    {key:'evidence',title:'Evidence library',description:'Public statements and official records.',href:path+'/evidence'},
    {key:'compare',title:'Compare legislators',description:'Compare votes on the same roll calls.',href:'/dashboard/legislators/compare?left='+encodeURIComponent(id)},
    {key:'accuracy',title:'Forecast accuracy',description:'Compare earlier predictions with official votes.',href:path+'/forecast-accuracy'},
  ] as const;
}
