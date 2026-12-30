export default function SetupValues({heading,rows,className='',renderRow}){
 return <div className={`setup-tyre-card ${className}`}>
  <h3>{heading}</h3>
  {rows.map(([label,value,unit=''])=>renderRow
   ?renderRow({label,value,unit})
   :<div className="setup-value-row" key={label}><span>{label}</span><strong>{value == null ? 'Unverified' : `${value}${unit}`}</strong></div>)}
 </div>
}
