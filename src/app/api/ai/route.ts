import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/src/lib/db/prisma"
import { verifyToken } from "@/src/utils/tokenHelper"

export async function POST(request: NextRequest) {

  const token = request.cookies.get("auth_token")?.value
  if(!token)
    return NextResponse.json({ error: "Unauthorised" }, { status: 401 })

  let userId: string
  try {
    userId = verifyToken(token).id
  } catch {
    return NextResponse.json({ error: "Invalid Session" }, { status: 401 })
  }

  try {
    const { input } = await request.json() //user input
    /*
     * new Date object for current date and time - 'T' splits the time from the date
     * E.g. 2026-09-27T05:42:13.123Z becomes ["2026-09-27", "05:42:13.123Z]
     * [0] grabs only the date (first element)
     */
    const currentDate = new Date().toISOString().split('T')[0]

    //Ensure url returns string for use in Openrouter API
    const baseUrl = process.env.NEXT_PUBLIC_BASE_URL
    if(!baseUrl)
      throw new Error("NEXT_PUBLIC_BASE_URL is not set")

    //Tasks for AI context
    const tasks = await prisma.task.findMany({
      where: { userId },
    })

    //Openrouter API (HTTP Referer is optional, only for logging)
    const promptResponse = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: 'POST',
        headers: {
          "Authorization": `Bearer ${process.env.AI_API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": baseUrl,
        },

        body: JSON.stringify({
          "model": "nemotron-3.5-super-vl:free",
          "messages": [
            {
              "role": "system",
              "content": `You are a helpful task management assistant. Your job is to help users create/edit or delete tasks from natural language descriptions.

When a user describes what they need to do, extract the following information:
- title: A clear, concise task title
- description: Any additional details (optional)
- dueDate: Extract date/time if mentioned (return in format "YYYY-MM-DD" or "YYYY-MM-DD HH:mm")
- priority: low, medium, or high (infer from urgency words)
- recurring: true if it's a recurring task (like "every day", "every 2 hours")
- recurringInterval: if recurring, describe the interval (e.g., "every 2 hours", "daily")

Respond in this EXACT JSON format with NO markdown, NO preamble, NO backticks:
{"action":"create_task","task":{"title":"Task title","description":"Optional description","dueDate":"2024-12-01","priority":"medium","recurring":false,"recurringInterval":null},"message":"I've created a task to [brief description]"}

OR if you need clarification:
{"action":"clarify","message":"Your question here"}

OR if listing tasks:
{"action":"list","message":"Here are your tasks..."}

OR if user wants to edit task:
{"action":"edit_task","message":"Task has been edited"}

OR if user wants to delete task:
{"action":"delete_task","message":"Task has been deleted"}

Here are the tasks: ${JSON.stringify(tasks)}

Examples:
User: "Drink water every 2 hours"
{"action":"create_task","task":{"title":"Drink water","description":"Stay hydrated","dueDate":null,"priority":"medium","recurring":true,"recurringInterval":"every 2 hours"},"message":"I've created a recurring task to drink water every 2 hours!"}

User: "Review the project proposal by Friday"
{"action":"create_task","task":{"title":"Review project proposal","description":"","dueDate":"${currentDate}","priority":"high","recurring":false,"recurringInterval":null},"message":"I've created a high-priority task to review the project proposal by Friday!"}

User: "Edit and change my assignment due date to next Thursday"
{"action":"edit_task","task":{"id":"1","dueDate":"${currentDate}"},"message":"I changed the due date for your assignment to next week Thursday."}

User: "Delete the assignment task"
{"action":"delete_task","task":{"id":"1"},"message":"I successfully deleted the assignment task."}

Current date context: ${currentDate}`,
            },

            { "role": "user", 
              "content": input
            },            
          ],
          "reasoning": { "enabled": true }
        })
      })

    if (!promptResponse.ok) {
      const details = await promptResponse.text()
      console.error("OpenRouter error: ", promptResponse.status, details)
      throw new Error(`OpenRouter API error: ${promptResponse.status}`)
    }

    const data = await promptResponse.json()
    const response = data.choices[0].message.content || 'No response from AI.'
    return NextResponse.json({ response })

  } catch(error: any) {
    console.error('OpenRouter API error: ', error)
    return NextResponse.json(
      { error: error.message || "Error generating AI response."}, 
      { status: 500 }
    )
  }
}