import {useState,useEffect} from 'react'
import {db} from './db'
import {supabase} from './supabase'
export function useProducts(){
 const [products,setProducts]=useState([]),[paymentTerms,setPaymentTerms]=useState([]),[paymentMethods,setPaymentMethods]=useState([]),[priceTables,setPriceTables]=useState([])
 const [loading,setLoading]=useState(true),[offline,setOffline]=useState(false)
 useEffect(()=>{
  let active=true
  async function load(){
   try{
    const [p,t,m,r]=await Promise.all([db.products_cache.toArray(),db.payment_terms_cache.toArray(),db.reference_cache.get('paymentMethods'),db.reference_cache.get('priceTables')])
    if(!active)return
    setProducts(p);setPaymentTerms(t);setPaymentMethods(m?.value||[]);setPriceTables(r?.value||[]);setLoading(false)
    if(!navigator.onLine){setOffline(true);return}
    const results=await Promise.all([supabase.from('products').select('*').eq('active',true).order('name'),supabase.from('payment_terms').select('*').eq('active',true).order('days'),supabase.from('erp_payment_methods').select('*').eq('active',true).order('description'),supabase.from('erp_price_tables').select('*').eq('active',true).order('description')])
    if(!active)return
    const [prod,terms,methods,tables]=results
    setOffline(results.some(x=>x.error))
    if(!prod.error&&prod.data){await db.transaction('rw',db.products_cache,async()=>{await db.products_cache.clear();await db.products_cache.bulkPut(prod.data)});if(active)setProducts(prod.data)}
    if(!terms.error&&terms.data){await db.transaction('rw',db.payment_terms_cache,async()=>{await db.payment_terms_cache.clear();await db.payment_terms_cache.bulkPut(terms.data)});if(active)setPaymentTerms(terms.data)}
    if(!methods.error&&methods.data){await db.reference_cache.put({key:'paymentMethods',value:methods.data});if(active)setPaymentMethods(methods.data)}
    if(!tables.error&&tables.data){await db.reference_cache.put({key:'priceTables',value:tables.data});if(active)setPriceTables(tables.data)}
   }catch(e){if(active)setOffline(true);console.warn('Falha na tabela local',e)}finally{if(active)setLoading(false)}
  }
  load();window.addEventListener('online',load);return()=>{active=false;window.removeEventListener('online',load)}
 },[])
 return {products,paymentTerms,paymentMethods,priceTables,loading,offline,MAX_DISCOUNT_PERCENT:10}
}
