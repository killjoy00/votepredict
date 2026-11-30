/** Presentation-only navigation, with explicit route destinations. */
export function legislatorProfileLinks(id:string){
  const path='/dashboard/legislators/'+encodeURIComponent(id);
  return [
    {key:'votes',title:'Voting history',description:'Term-by-term roll calls, party departures and source records.',href:path+'/votes'},
    {key:'committee',title:'Committee voting',description:'Accepted Senate votes and separate raw observations.',href:path+'/committee-votes'},
    {key:'activity',title:'Legislative activity',description:'Authorship, recorded passage, committee and leadership records.',href:path+'/activity'},
    {key:'evidence',title:'Evidence library',description:'Search source-backed statements, context and provenance.',href:path+'/evidence'},
    {key:'compare',title:'Compare legislators',description:'Shared exact roll calls, agreement and different choices.',href:'/dashboard/legislators/compare?left='+encodeURIComponent(id)},
    {key:'accuracy',title:'Forecast accuracy',description:'Saved pre-vote predictions, official outcomes and calibration.',href:path+'/forecast-accuracy'},
  ] as const;
}
